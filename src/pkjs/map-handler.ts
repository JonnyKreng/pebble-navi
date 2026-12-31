import {
  BehaviorSubject,
  catchError,
  EMPTY,
  filter,
  from,
  map,
  Observable,
  switchMap,
  takeUntil,
  tap,
} from 'rxjs';
import { MapState, renderForState, RenderOutput } from './server/stateRenderer';
import { Destination } from './index';
import { distanceToRoute, RouteResult, routeProgress } from './server/routing';
import {
  asciiNormalize,
  encodeAdaptive,
  loadExperimentalEnabled,
  loadSettings,
  loadUnits,
  saveSettings,
  loadBrightness,
  loadShowDestinationHint,
  loadMinimumUpdateTime,
  loadVibrationDisabled,
  loadNavInfoLine2Size,
} from './helper';
import { ENABLE_LOGS } from './test-data';

type PartialMapState = Partial<MapState>;
const DEFAULT_ZOOM = 16;
const DEFAULT_CHUNK = 2000;

export const RouteMode = {
  WALKING: 0,
  CYCLING: 1,
  DRIVING: 2,
} as const;

const ROUTE_MODE_NAMES: Record<number, string> = {
  [RouteMode.WALKING]: 'walking',
  [RouteMode.CYCLING]: 'cycling',
  [RouteMode.DRIVING]: 'driving',
} as const;

export class MapHandler {
  private chunk_size: number = DEFAULT_CHUNK;
  private existingRoute: RouteResult | undefined = undefined;
  private rendering = false;
  private pendingState: PartialMapState | null = null;
  private bitmapStreamId = 0;
  private lastRecalc = 0;
  private lastRenderTime = 0;
  private lastRenderedState: MapState | null = null;
  private isBw = false;
  private rotationMode = false;
  private isEmulator = false;
  private readonly mapState = new BehaviorSubject<PartialMapState>({});
  private userVerticalOffset: number | undefined = undefined;
  private panOffsetX = 0;
  private panOffsetY = 0;
  private lastVibrateStepKey = '';
  private lastVibratedStepLocation: string | null = null;

  constructor(destroyApp: Observable<void>) {
    const info = Pebble.getActiveWatchInfo();
    let w = 144;
    let h = 168;

    switch (info.platform) {
      case 'emery':
        w = 200;
        h = 228;
        break;
      case 'gabbro':
        w = 260;
        h = 260;
        this.userVerticalOffset = 0.7;
        break;
      case 'chalk':
        w = 180;
        h = 180;
        this.userVerticalOffset = 0.6;
        break;
      case 'flint':
      case 'aplite':
      case 'diorite':
        w = 144;
        h = 168;
        this.isBw = true;
        break;
      default:
        break;
    }

    if (ENABLE_LOGS)
      console.log('Platform=' + info.platform + ' model=' + info.model + ' size=' + w + 'x' + h);

    this.isEmulator = (info.model && info.model.indexOf('qemu') !== -1) || false;

    this.mapState
      .pipe(
        takeUntil(destroyApp),
        filter(
          (state): boolean =>
            state.zoom !== undefined &&
            state.height !== undefined &&
            state.width !== undefined &&
            state.currentPos !== undefined &&
            state.mode !== undefined,
        ),
        map((state: PartialMapState) => <MapState>state),
        filter((state: MapState) => {
          const now = Date.now();
          const minUpdateSecs = loadMinimumUpdateTime();
          const minUpdateTimeMs = minUpdateSecs * 1000;

          if (this.lastRenderedState !== null && minUpdateTimeMs > 0) {
            const isManualAction =
              state.zoom !== this.lastRenderedState.zoom ||
              state.mode !== this.lastRenderedState.mode ||
              state.rotationMode !== this.lastRenderedState.rotationMode ||
              state.panX !== this.lastRenderedState.panX ||
              state.panY !== this.lastRenderedState.panY ||
              JSON.stringify(state.dest) !== JSON.stringify(this.lastRenderedState.dest) ||
              JSON.stringify(state.origin) !== JSON.stringify(this.lastRenderedState.origin);

            if (!isManualAction) {
              if (now - this.lastRenderTime < minUpdateTimeMs) {
                if (ENABLE_LOGS)
                  console.log(
                    'Throttling location update: ' +
                      (now - this.lastRenderTime) +
                      'ms since last render',
                  );
                return false;
              }
            }
          }
          return true;
        }),
        filter((state) => {
          if (this.rendering) {
            // Coalesce: remember the latest state and render it when the
            // current render finishes, instead of dropping the update.
            this.pendingState = state;
            return false;
          }
          return true;
        }),
        tap(() => (this.rendering = true)),
        tap((state) => {
          if (
            this.existingRoute !== undefined &&
            state.currentPos !== undefined &&
            state.dest !== undefined
          ) {
            const d = distanceToRoute(
              state.currentPos.lat,
              state.currentPos.lng,
              this.existingRoute.coordinates,
            );
            if (d > this.getRecalculationDistance() && this.canRecalc()) {
              console.log('Off route by ' + Math.round(d) + 'm, recalculating');
              this.existingRoute = undefined;
              state.origin = state.currentPos;
              Pebble.sendAppMessage(
                { NAV_INFO_LINE1: 'Recalculating...', NAV_INFO_LINE2: '', ROUTE_ACTIVE: 0 },
                () => {},
                (err) => console.error('Recalculating send failed: ' + err.error),
              );
            }
          }
        }),
        switchMap((state) => {
          if (ENABLE_LOGS) {
            console.time('renderForState');
            console.time('pipeline');
          }
          const stateWithBrightness = { ...state, brightness: loadBrightness() };
          return from(
            renderForState(
              stateWithBrightness,
              this.existingRoute,
              this.isBw,
              this.userVerticalOffset,
            ),
          ).pipe(
            tap(() => {
              if (ENABLE_LOGS) console.timeEnd('renderForState');
            }),
            map((output) => ({ output, state })),
          );
        }),
        tap(() => (this.rendering = false)),
        tap(({ output, state }) => {
          this.lastRenderTime = Date.now();
          this.lastRenderedState = state;
          this.onMapRendered(output, state.currentPos);
        }),
        tap(() => {
          if (this.pendingState) {
            const pending = this.pendingState;
            this.pendingState = null;
            this.mapState.next(pending);
          }
        }),
        catchError((err) => {
          console.error('Map pipeline error:', err);
          this.rendering = false;
          this.pendingState = null;
          return EMPTY;
        }),
      )
      .subscribe();

    // Set initial Data (load saved settings or use defaults)
    const saved = loadSettings();
    this.rotationMode = saved.rotationMode;
    this.mapState.next({
      ...this.mapState.value,
      zoom: saved.zoom,
      mode: saved.mode,
      width: w,
      height: h,
      rotationMode: saved.rotationMode,
    });
  }

  public setChunkSize(size: number): void {
    if (this.isEmulator) return;
    if (!loadExperimentalEnabled()) return;
    this.chunk_size = Math.max(DEFAULT_CHUNK, size - 128);
    if (ENABLE_LOGS) console.log('Chunk size set to', size);
  }

  public pan(dx: number, dy: number): void {
    this.panOffsetX += dx;
    this.panOffsetY += dy;
    this.mapState.next({
      ...this.mapState.value,
      panX: this.panOffsetX,
      panY: this.panOffsetY,
    });
  }

  public recenter(): void {
    this.panOffsetX = 0;
    this.panOffsetY = 0;
    this.mapState.next({
      ...this.mapState.value,
      panX: 0,
      panY: 0,
    });
  }

  public onSettingsChanged(): void {
    this.lastRenderTime = 0;
    this.lastRenderedState = null;
    this.mapState.next({
      ...this.mapState.value,
    });
  }

  public getRouteMode(): number {
    const mode = this.mapState.value.mode;
    if (mode === 'walking') return 0;
    if (mode === 'cycling') return 1;
    return 2;
  }

  public getRotationMode(): boolean {
    return this.rotationMode;
  }

  public updatePosition(pos: GeolocationPosition): void {
    if (ENABLE_LOGS) console.info('updatePosition');

    const state = this.mapState.value;
    const currentPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };

    this.mapState.next({
      ...state,
      currentPos,
      origin: state.origin ?? (state.dest ? currentPos : undefined),
      bearing: pos.coords.heading ?? undefined,
    });
  }

  public selectRoute(destination: Destination): void {
    if (ENABLE_LOGS) console.info('selectRoute');

    this.lastVibrateStepKey = '';
    this.existingRoute = undefined;
    const state = this.mapState.value;

    this.mapState.next({
      ...state,
      dest: destination,
      origin: state.currentPos,
    });
  }

  public getCurrentPosition(): { lat: number; lng: number } | undefined {
    return this.mapState.value.currentPos;
  }

  public getRouteCoords(): [number, number][] | undefined {
    return this.existingRoute?.coordinates;
  }

  public resetRoute(): void {
    if (ENABLE_LOGS) console.info('resetRoute');

    this.lastVibrateStepKey = '';
    this.existingRoute = undefined;
    this.mapState.next({
      ...this.mapState.value,
      dest: undefined,
      origin: undefined,
    });
  }

  public setMode(mode: number): void {
    console.log('setMode', mode);

    const name = ROUTE_MODE_NAMES[mode];
    if (name) {
      this.existingRoute = undefined;
      this.mapState.next({
        ...this.mapState.value,
        mode: name,
      });
      const s = this.mapState.value;
      saveSettings({ zoom: s.zoom!, mode: name, rotationMode: this.rotationMode });
    }
  }

  public setRotationMode(enabled: boolean): void {
    console.log('setRotationMode', enabled);
    this.rotationMode = enabled;
    this.mapState.next({
      ...this.mapState.value,
      rotationMode: enabled,
    });
    const s = this.mapState.value;
    saveSettings({ zoom: s.zoom!, mode: s.mode!, rotationMode: enabled });
  }

  public zoom(zoom: number): void {
    if (ENABLE_LOGS) console.info('zoom', zoom);

    const state = this.mapState.value;

    const oldZoom = state.zoom ?? DEFAULT_ZOOM;
    let newZoom = state.zoom ? state.zoom + zoom : DEFAULT_ZOOM;
    newZoom = Math.max(1, Math.min(18, newZoom));

    if (newZoom !== oldZoom && (this.panOffsetX !== 0 || this.panOffsetY !== 0)) {
      const factor = Math.pow(2, newZoom - oldZoom);
      this.panOffsetX = Math.round(this.panOffsetX * factor);
      this.panOffsetY = Math.round(this.panOffsetY * factor);
    }

    this.mapState.next({
      ...state,
      zoom: newZoom,
      panX: this.panOffsetX,
      panY: this.panOffsetY,
    });
    saveSettings({ zoom: newZoom, mode: state.mode!, rotationMode: this.rotationMode });
  }

  private canRecalc(): boolean {
    const now = Date.now();
    if (now - this.lastRecalc < 30000) return false;
    this.lastRecalc = now;
    return true;
  }

  private onMapRendered(
    renderOutput: RenderOutput,
    currentPos?: { lat: number; lng: number },
  ): void {
    this.existingRoute = renderOutput.route;

    this.sendRouteToWatch(renderOutput, currentPos);
    this.sendBitmapToWatch(renderOutput.pixels);
  }

  private sendBitmapToWatch(pixels: Uint8Array): void {
    // A new stream supersedes any in-flight one; the old chain's ack and
    // retry callbacks check the id and abandon themselves.
    const streamId = ++this.bitmapStreamId;

    const chunkSize = this.chunk_size;
    let compressed: Uint8Array;
    try {
      if (ENABLE_LOGS) console.time('compress');
      compressed = encodeAdaptive(pixels);
      if (ENABLE_LOGS) console.timeEnd('compress');
    } catch (e) {
      console.error('Compression failed:', e);
      return;
    }
    const totalChunks = Math.ceil(compressed.length / chunkSize);
    if (ENABLE_LOGS)
      console.log(
        'sendBitmapToWatch: pixels=' +
          pixels.length +
          ' bytes, compressed=' +
          compressed.length +
          ', chunks=' +
          totalChunks,
      );

    const MAX_RETRIES = 3;

    if (ENABLE_LOGS) console.time('sendBitmap');

    const sendChunk = (index: number, retries: number = MAX_RETRIES): void => {
      if (streamId !== this.bitmapStreamId) return;
      if (index >= totalChunks) {
        if (ENABLE_LOGS) {
          console.timeEnd('sendBitmap');
          console.timeEnd('pipeline');
          console.log('Finished sending chunk ' + totalChunks);
        }
        return;
      }

      const start = index * chunkSize;
      const end = Math.min(start + chunkSize, compressed.length);
      const bytes: number[] = [];
      for (let i = start; i < end; i++) {
        bytes.push(compressed[i]);
      }

      if (ENABLE_LOGS)
        console.log('Sending chunk ' + index + '/' + totalChunks + ' (' + bytes.length + ' bytes)');

      Pebble.sendAppMessage(
        {
          IMAGE_CHUNK_INDEX: index,
          IMAGE_CHUNKS_TOTAL: totalChunks,
          IMAGE_CHUNK_DATA: bytes,
          IMAGE_STREAM_ID: streamId,
        },
        () => {
          if (streamId !== this.bitmapStreamId) return;
          sendChunk(index + 1);
          if (ENABLE_LOGS) console.log('Chunk ' + index + ' acked');
        },
        (err: any) => {
          console.error('Chunk ' + index + ' failed: ' + JSON.stringify(err.error));
          if (retries > 0) {
            const delay = (MAX_RETRIES - retries + 1) * 1000;
            if (ENABLE_LOGS)
              console.log(
                'Retrying chunk ' + index + ' in ' + delay + 'ms (' + retries + ' retries left)',
              );
            setTimeout(() => {
              if (streamId !== this.bitmapStreamId) return;
              sendChunk(index, retries - 1);
            }, delay);
          } else {
            console.error('Giving up on chunk ' + index + ' after ' + MAX_RETRIES + ' retries');
          }
        },
      );
    };

    sendChunk(0);
  }

  private sendRouteToWatch(output: RenderOutput, currentPos?: { lat: number; lng: number }): void {
    const dict: Record<string, any> = {};
    const units = loadUnits();

    if (!output.route) {
      if (output.routeError) {
        dict.NAV_INFO_LINE1 = 'Routing failed';
        dict.NAV_INFO_LINE2 = 'Check connection';
      } else if (loadShowDestinationHint()) {
        dict.NAV_INFO_LINE1 = 'Select Destination';
        dict.NAV_INFO_LINE2 = 'Add Destination in Pebble-App';
      } else {
        dict.NAV_INFO_LINE1 = '';
        dict.NAV_INFO_LINE2 = '';
      }
      dict.ROUTE_ACTIVE = 0;
    } else {
      let remainingDist = output.route.distance;
      let remainingDuration = output.route.duration;

      if (currentPos) {
        const progress = routeProgress(output.route.coordinates, currentPos);
        remainingDist = Math.max(0, output.route.distance - progress.cumDist);
        remainingDuration =
          output.route.distance > 0
            ? output.route.duration * (remainingDist / output.route.distance)
            : output.route.duration;
      }

      const d = remainingDist;
      const m = Math.round(remainingDuration / 60);
      const h = Math.floor(m / 60);
      const mins = m % 60;
      const time = h > 0 ? (mins > 0 ? `${h} h ${mins} min` : `${h} h`) : `${m} min`;

      // Navigation Info 2st Line
      if (units === 'imperial') {
        const mi = d / 1609.344;
        dict.NAV_INFO_LINE1 =
          mi >= 0.1 ? `${mi.toFixed(1)} mi  ${time}` : `${Math.round(d / 0.3048)} ft  ${time}`;
      } else {
        dict.NAV_INFO_LINE1 =
          d >= 1000 ? `${(d / 1000).toFixed(1)} km  ${time}` : `${Math.round(d)} m  ${time}`;
      }
      dict.ROUTE_ACTIVE = 1;

      // Navigation Info 1st Line
      const ns = output.nextStep;
      if (ns && Math.round(ns.remainingDist) > 0) {
        const stepDist =
          units === 'imperial'
            ? `${Math.round(ns.remainingDist / 0.3048)} ft`
            : `${Math.round(ns.remainingDist)} m`;

        const size = loadNavInfoLine2Size();
        if (size == 'small') {
          dict.NAV_INFO_LINE2 = `${ns.step.modifier || ''} ${asciiNormalize(ns.step.name) || ''} (${stepDist})`;
        } else {
          dict.NAV_INFO_LINE2 = `${ns.step.modifier || ''} (${stepDist})`;
        }
      } else {
        dict.NAV_INFO_LINE2 = '';
      }

      // Vibration
      const mode = this.mapState.value.mode;
      const vibrationDisabled = loadVibrationDisabled();

      if (mode !== 'driving' && !vibrationDisabled) {
        let vibratePattern = 0;

        if (ns && ns.step.modifier && Math.round(ns.remainingDist) > 0) {
          const stepKey = `${ns.step.location.lat},${ns.step.location.lng}`;
          const isWalk = mode === 'walking';
          const isCycle = mode === 'cycling';
          const dist = ns.remainingDist;
          if (
            stepKey !== this.lastVibrateStepKey &&
            ((isWalk && dist <= 10) || (isCycle && dist <= 30))
          ) {
            const mod = ns.step.modifier;
            if (mod === 'left' || mod === 'sharp left') {
              vibratePattern = 1;
            } else if (mod === 'right' || mod === 'sharp right') {
              vibratePattern = 2;
            }
            if (vibratePattern !== 0) {
              this.lastVibrateStepKey = stepKey;
            }
          }
        }

        const stepLocation = ns ? `${ns.step.location.lat},${ns.step.location.lng}` : null;
        if (vibratePattern !== 0) {
          if (stepLocation && stepLocation === this.lastVibratedStepLocation) {
            vibratePattern = 0;
          } else {
            this.lastVibratedStepLocation = stepLocation;
          }
        } else {
          this.lastVibratedStepLocation = null;
        }
        dict.VIBRATE_PATTERN = vibratePattern;
      }
    }

    Pebble.sendAppMessage(
      dict,
      () => {},
      (err) => console.error('Route info send failed: ' + err.error),
    );
  }

  private getRecalculationDistance() {
    switch (this.mapState.value.mode) {
      case 'walking':
        return 15;
      case 'cycling':
        return 45;
      default:
        return 100;
    }
  }
}
