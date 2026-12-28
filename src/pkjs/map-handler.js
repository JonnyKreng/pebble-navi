"use strict";
var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.MapHandler = exports.RouteMode = void 0;
var rxjs_1 = require("rxjs");
var stateRenderer_1 = require("./server/stateRenderer");
var routing_1 = require("./server/routing");
var helper_1 = require("./helper");
var test_data_1 = require("./test-data");
var DEFAULT_ZOOM = 16;
var DEFAULT_CHUNK = 2000;
exports.RouteMode = {
    WALKING: 0,
    CYCLING: 1,
    DRIVING: 2,
};
var ROUTE_MODE_NAMES = (_a = {},
    _a[exports.RouteMode.WALKING] = 'walking',
    _a[exports.RouteMode.CYCLING] = 'cycling',
    _a[exports.RouteMode.DRIVING] = 'driving',
    _a);
var MapHandler = /** @class */ (function () {
    function MapHandler(destroyApp) {
        var _this = this;
        this.chunk_size = DEFAULT_CHUNK;
        this.existingRoute = undefined;
        this.rendering = false;
        this.pendingState = null;
        this.bitmapStreamId = 0;
        this.lastRecalc = 0;
        this.lastRenderTime = 0;
        this.lastRenderedState = null;
        this.isBw = false;
        this.rotationMode = false;
        this.isEmulator = false;
        this.mapState = new rxjs_1.BehaviorSubject({});
        this.userVerticalOffset = undefined;
        this.panOffsetX = 0;
        this.panOffsetY = 0;
        this.lastVibrateStepKey = '';
        this.lastVibratedStepLocation = null;
        var info = Pebble.getActiveWatchInfo();
        var w = 144;
        var h = 168;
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
        if (test_data_1.ENABLE_LOGS)
            console.log('Platform=' + info.platform + ' model=' + info.model + ' size=' + w + 'x' + h);
        this.isEmulator = (info.model && info.model.indexOf('qemu') !== -1) || false;
        this.mapState
            .pipe((0, rxjs_1.takeUntil)(destroyApp), (0, rxjs_1.filter)(function (state) {
            return state.zoom !== undefined &&
                state.height !== undefined &&
                state.width !== undefined &&
                state.currentPos !== undefined &&
                state.mode !== undefined;
        }), (0, rxjs_1.map)(function (state) { return state; }), (0, rxjs_1.filter)(function (state) {
            var now = Date.now();
            var minUpdateSecs = (0, helper_1.loadMinimumUpdateTime)();
            var minUpdateTimeMs = minUpdateSecs * 1000;
            if (_this.lastRenderedState !== null && minUpdateTimeMs > 0) {
                var isManualAction = state.zoom !== _this.lastRenderedState.zoom ||
                    state.mode !== _this.lastRenderedState.mode ||
                    state.rotationMode !== _this.lastRenderedState.rotationMode ||
                    state.panX !== _this.lastRenderedState.panX ||
                    state.panY !== _this.lastRenderedState.panY ||
                    JSON.stringify(state.dest) !== JSON.stringify(_this.lastRenderedState.dest) ||
                    JSON.stringify(state.origin) !== JSON.stringify(_this.lastRenderedState.origin);
                if (!isManualAction) {
                    if (now - _this.lastRenderTime < minUpdateTimeMs) {
                        if (test_data_1.ENABLE_LOGS)
                            console.log('Throttling location update: ' +
                                (now - _this.lastRenderTime) +
                                'ms since last render');
                        return false;
                    }
                }
            }
            return true;
        }), (0, rxjs_1.filter)(function (state) {
            if (_this.rendering) {
                // Coalesce: remember the latest state and render it when the
                // current render finishes, instead of dropping the update.
                _this.pendingState = state;
                return false;
            }
            return true;
        }), (0, rxjs_1.tap)(function () { return (_this.rendering = true); }), (0, rxjs_1.tap)(function (state) {
            if (_this.existingRoute !== undefined &&
                state.currentPos !== undefined &&
                state.dest !== undefined) {
                var d = (0, routing_1.distanceToRoute)(state.currentPos.lat, state.currentPos.lng, _this.existingRoute.coordinates);
                if (d > _this.getRecalculationDistance() && _this.canRecalc()) {
                    console.log('Off route by ' + Math.round(d) + 'm, recalculating');
                    _this.existingRoute = undefined;
                    state.origin = state.currentPos;
                    Pebble.sendAppMessage({ NAV_INFO_LINE1: 'Recalculating...', NAV_INFO_LINE2: '', ROUTE_ACTIVE: 0 }, function () { }, function (err) { return console.error('Recalculating send failed: ' + err.error); });
                }
            }
        }), (0, rxjs_1.switchMap)(function (state) {
            if (test_data_1.ENABLE_LOGS) {
                console.time('renderForState');
                console.time('pipeline');
            }
            var stateWithBrightness = __assign(__assign({}, state), { brightness: (0, helper_1.loadBrightness)() });
            return (0, rxjs_1.from)((0, stateRenderer_1.renderForState)(stateWithBrightness, _this.existingRoute, _this.isBw, _this.userVerticalOffset)).pipe((0, rxjs_1.tap)(function () {
                if (test_data_1.ENABLE_LOGS)
                    console.timeEnd('renderForState');
            }), (0, rxjs_1.map)(function (output) { return ({ output: output, state: state }); }));
        }), (0, rxjs_1.tap)(function () { return (_this.rendering = false); }), (0, rxjs_1.tap)(function (_a) {
            var output = _a.output, state = _a.state;
            _this.lastRenderTime = Date.now();
            _this.lastRenderedState = state;
            _this.onMapRendered(output, state.currentPos);
        }), (0, rxjs_1.tap)(function () {
            if (_this.pendingState) {
                var pending = _this.pendingState;
                _this.pendingState = null;
                _this.mapState.next(pending);
            }
        }), (0, rxjs_1.catchError)(function (err) {
            console.error('Map pipeline error:', err);
            _this.rendering = false;
            _this.pendingState = null;
            return rxjs_1.EMPTY;
        }))
            .subscribe();
        // Set initial Data (load saved settings or use defaults)
        var saved = (0, helper_1.loadSettings)();
        this.rotationMode = saved.rotationMode;
        this.mapState.next(__assign(__assign({}, this.mapState.value), { zoom: saved.zoom, mode: saved.mode, width: w, height: h, rotationMode: saved.rotationMode }));
    }
    MapHandler.prototype.setChunkSize = function (size) {
        if (this.isEmulator)
            return;
        if (!(0, helper_1.loadExperimentalEnabled)())
            return;
        this.chunk_size = Math.max(DEFAULT_CHUNK, size - 128);
        if (test_data_1.ENABLE_LOGS)
            console.log('Chunk size set to', size);
    };
    MapHandler.prototype.pan = function (dx, dy) {
        this.panOffsetX += dx;
        this.panOffsetY += dy;
        this.mapState.next(__assign(__assign({}, this.mapState.value), { panX: this.panOffsetX, panY: this.panOffsetY }));
    };
    MapHandler.prototype.recenter = function () {
        this.panOffsetX = 0;
        this.panOffsetY = 0;
        this.mapState.next(__assign(__assign({}, this.mapState.value), { panX: 0, panY: 0 }));
    };
    MapHandler.prototype.onSettingsChanged = function () {
        this.lastRenderTime = 0;
        this.lastRenderedState = null;
        this.mapState.next(__assign({}, this.mapState.value));
    };
    MapHandler.prototype.getRouteMode = function () {
        var mode = this.mapState.value.mode;
        if (mode === 'walking')
            return 0;
        if (mode === 'cycling')
            return 1;
        return 2;
    };
    MapHandler.prototype.getRotationMode = function () {
        return this.rotationMode;
    };
    MapHandler.prototype.updatePosition = function (pos) {
        var _a, _b;
        if (test_data_1.ENABLE_LOGS)
            console.info('updatePosition');
        var state = this.mapState.value;
        var currentPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        this.mapState.next(__assign(__assign({}, state), { currentPos: currentPos, origin: (_a = state.origin) !== null && _a !== void 0 ? _a : (state.dest ? currentPos : undefined), bearing: (_b = pos.coords.heading) !== null && _b !== void 0 ? _b : undefined }));
    };
    MapHandler.prototype.selectRoute = function (destination) {
        if (test_data_1.ENABLE_LOGS)
            console.info('selectRoute');
        this.lastVibrateStepKey = '';
        this.existingRoute = undefined;
        var state = this.mapState.value;
        this.mapState.next(__assign(__assign({}, state), { dest: destination, origin: state.currentPos }));
    };
    MapHandler.prototype.getCurrentPosition = function () {
        return this.mapState.value.currentPos;
    };
    MapHandler.prototype.getRouteCoords = function () {
        var _a;
        return (_a = this.existingRoute) === null || _a === void 0 ? void 0 : _a.coordinates;
    };
    MapHandler.prototype.resetRoute = function () {
        if (test_data_1.ENABLE_LOGS)
            console.info('resetRoute');
        this.lastVibrateStepKey = '';
        this.existingRoute = undefined;
        this.mapState.next(__assign(__assign({}, this.mapState.value), { dest: undefined, origin: undefined }));
    };
    MapHandler.prototype.setMode = function (mode) {
        console.log('setMode', mode);
        var name = ROUTE_MODE_NAMES[mode];
        if (name) {
            this.existingRoute = undefined;
            this.mapState.next(__assign(__assign({}, this.mapState.value), { mode: name }));
            var s = this.mapState.value;
            (0, helper_1.saveSettings)({ zoom: s.zoom, mode: name, rotationMode: this.rotationMode });
        }
    };
    MapHandler.prototype.setRotationMode = function (enabled) {
        console.log('setRotationMode', enabled);
        this.rotationMode = enabled;
        this.mapState.next(__assign(__assign({}, this.mapState.value), { rotationMode: enabled }));
        var s = this.mapState.value;
        (0, helper_1.saveSettings)({ zoom: s.zoom, mode: s.mode, rotationMode: enabled });
    };
    MapHandler.prototype.zoom = function (zoom) {
        var _a;
        if (test_data_1.ENABLE_LOGS)
            console.info('zoom', zoom);
        var state = this.mapState.value;
        var oldZoom = (_a = state.zoom) !== null && _a !== void 0 ? _a : DEFAULT_ZOOM;
        var newZoom = state.zoom ? state.zoom + zoom : DEFAULT_ZOOM;
        newZoom = Math.max(1, Math.min(18, newZoom));
        if (newZoom !== oldZoom && (this.panOffsetX !== 0 || this.panOffsetY !== 0)) {
            var factor = Math.pow(2, newZoom - oldZoom);
            this.panOffsetX = Math.round(this.panOffsetX * factor);
            this.panOffsetY = Math.round(this.panOffsetY * factor);
        }
        this.mapState.next(__assign(__assign({}, state), { zoom: newZoom, panX: this.panOffsetX, panY: this.panOffsetY }));
        (0, helper_1.saveSettings)({ zoom: newZoom, mode: state.mode, rotationMode: this.rotationMode });
    };
    MapHandler.prototype.canRecalc = function () {
        var now = Date.now();
        if (now - this.lastRecalc < 30000)
            return false;
        this.lastRecalc = now;
        return true;
    };
    MapHandler.prototype.onMapRendered = function (renderOutput, currentPos) {
        this.existingRoute = renderOutput.route;
        this.sendRouteToWatch(renderOutput, currentPos);
        this.sendBitmapToWatch(renderOutput.pixels);
    };
    MapHandler.prototype.sendBitmapToWatch = function (pixels) {
        var _this = this;
        // A new stream supersedes any in-flight one; the old chain's ack and
        // retry callbacks check the id and abandon themselves.
        var streamId = ++this.bitmapStreamId;
        var chunkSize = this.chunk_size;
        var compressed;
        try {
            if (test_data_1.ENABLE_LOGS)
                console.time('compress');
            compressed = (0, helper_1.encodeAdaptive)(pixels);
            if (test_data_1.ENABLE_LOGS)
                console.timeEnd('compress');
        }
        catch (e) {
            console.error('Compression failed:', e);
            return;
        }
        var totalChunks = Math.ceil(compressed.length / chunkSize);
        if (test_data_1.ENABLE_LOGS)
            console.log('sendBitmapToWatch: pixels=' +
                pixels.length +
                ' bytes, compressed=' +
                compressed.length +
                ', chunks=' +
                totalChunks);
        var MAX_RETRIES = 3;
        if (test_data_1.ENABLE_LOGS)
            console.time('sendBitmap');
        var sendChunk = function (index, retries) {
            if (retries === void 0) { retries = MAX_RETRIES; }
            if (streamId !== _this.bitmapStreamId)
                return;
            if (index >= totalChunks) {
                if (test_data_1.ENABLE_LOGS) {
                    console.timeEnd('sendBitmap');
                    console.timeEnd('pipeline');
                    console.log('Finished sending chunk ' + totalChunks);
                }
                return;
            }
            var start = index * chunkSize;
            var end = Math.min(start + chunkSize, compressed.length);
            var bytes = [];
            for (var i = start; i < end; i++) {
                bytes.push(compressed[i]);
            }
            if (test_data_1.ENABLE_LOGS)
                console.log('Sending chunk ' + index + '/' + totalChunks + ' (' + bytes.length + ' bytes)');
            Pebble.sendAppMessage({
                IMAGE_CHUNK_INDEX: index,
                IMAGE_CHUNKS_TOTAL: totalChunks,
                IMAGE_CHUNK_DATA: bytes,
                IMAGE_STREAM_ID: streamId,
            }, function () {
                if (streamId !== _this.bitmapStreamId)
                    return;
                sendChunk(index + 1);
                if (test_data_1.ENABLE_LOGS)
                    console.log('Chunk ' + index + ' acked');
            }, function (err) {
                console.error('Chunk ' + index + ' failed: ' + JSON.stringify(err.error));
                if (retries > 0) {
                    var delay = (MAX_RETRIES - retries + 1) * 1000;
                    if (test_data_1.ENABLE_LOGS)
                        console.log('Retrying chunk ' + index + ' in ' + delay + 'ms (' + retries + ' retries left)');
                    setTimeout(function () {
                        if (streamId !== _this.bitmapStreamId)
                            return;
                        sendChunk(index, retries - 1);
                    }, delay);
                }
                else {
                    console.error('Giving up on chunk ' + index + ' after ' + MAX_RETRIES + ' retries');
                }
            });
        };
        sendChunk(0);
    };
    MapHandler.prototype.sendRouteToWatch = function (output, currentPos) {
        var dict = {};
        var units = (0, helper_1.loadUnits)();
        if (!output.route) {
            if (output.routeError) {
                dict.NAV_INFO_LINE1 = 'Routing failed';
                dict.NAV_INFO_LINE2 = 'Check connection';
            }
            else if ((0, helper_1.loadShowDestinationHint)()) {
                dict.NAV_INFO_LINE1 = 'Select Destination';
                dict.NAV_INFO_LINE2 = 'Add Destination in Pebble-App';
            }
            else {
                dict.NAV_INFO_LINE1 = '';
                dict.NAV_INFO_LINE2 = '';
            }
            dict.ROUTE_ACTIVE = 0;
        }
        else {
            var remainingDist = output.route.distance;
            var remainingDuration = output.route.duration;
            if (currentPos) {
                var progress = (0, routing_1.routeProgress)(output.route.coordinates, currentPos);
                remainingDist = Math.max(0, output.route.distance - progress.cumDist);
                remainingDuration =
                    output.route.distance > 0
                        ? output.route.duration * (remainingDist / output.route.distance)
                        : output.route.duration;
            }
            var d = remainingDist;
            var m = Math.round(remainingDuration / 60);
            var h = Math.floor(m / 60);
            var mins = m % 60;
            var time = h > 0 ? (mins > 0 ? "".concat(h, " h ").concat(mins, " min") : "".concat(h, " h")) : "".concat(m, " min");
            // Navigation Info 2st Line
            if (units === 'imperial') {
                var mi = d / 1609.344;
                dict.NAV_INFO_LINE1 =
                    mi >= 0.1 ? "".concat(mi.toFixed(1), " mi  ").concat(time) : "".concat(Math.round(d / 0.3048), " ft  ").concat(time);
            }
            else {
                dict.NAV_INFO_LINE1 =
                    d >= 1000 ? "".concat((d / 1000).toFixed(1), " km  ").concat(time) : "".concat(Math.round(d), " m  ").concat(time);
            }
            dict.ROUTE_ACTIVE = 1;
            // Navigation Info 1st Line
            var ns = output.nextStep;
            if (ns && Math.round(ns.remainingDist) > 0) {
                var stepDist = units === 'imperial'
                    ? "".concat(Math.round(ns.remainingDist / 0.3048), " ft")
                    : "".concat(Math.round(ns.remainingDist), " m");
                var size = (0, helper_1.loadNavInfoLine2Size)();
                if (size == 'small') {
                    dict.NAV_INFO_LINE2 = "".concat(ns.step.modifier || '', " ").concat((0, helper_1.asciiNormalize)(ns.step.name) || '', " (").concat(stepDist, ")");
                }
                else {
                    dict.NAV_INFO_LINE2 = "".concat(ns.step.modifier || '', " (").concat(stepDist, ")");
                }
            }
            else {
                dict.NAV_INFO_LINE2 = '';
            }
            // Vibration
            var mode = this.mapState.value.mode;
            var vibrationDisabled = (0, helper_1.loadVibrationDisabled)();
            if (mode !== 'driving' && !vibrationDisabled) {
                var vibratePattern = 0;
                if (ns && ns.step.modifier && Math.round(ns.remainingDist) > 0) {
                    var stepKey = "".concat(ns.step.location.lat, ",").concat(ns.step.location.lng);
                    var isWalk = mode === 'walking';
                    var isCycle = mode === 'cycling';
                    var dist = ns.remainingDist;
                    if (stepKey !== this.lastVibrateStepKey &&
                        ((isWalk && dist <= 10) || (isCycle && dist <= 30))) {
                        var mod = ns.step.modifier;
                        if (mod === 'left' || mod === 'sharp left') {
                            vibratePattern = 1;
                        }
                        else if (mod === 'right' || mod === 'sharp right') {
                            vibratePattern = 2;
                        }
                        if (vibratePattern !== 0) {
                            this.lastVibrateStepKey = stepKey;
                        }
                    }
                }
                var stepLocation = ns ? "".concat(ns.step.location.lat, ",").concat(ns.step.location.lng) : null;
                if (vibratePattern !== 0) {
                    if (stepLocation && stepLocation === this.lastVibratedStepLocation) {
                        vibratePattern = 0;
                    }
                    else {
                        this.lastVibratedStepLocation = stepLocation;
                    }
                }
                else {
                    this.lastVibratedStepLocation = null;
                }
                dict.VIBRATE_PATTERN = vibratePattern;
            }
        }
        Pebble.sendAppMessage(dict, function () { }, function (err) { return console.error('Route info send failed: ' + err.error); });
    };
    MapHandler.prototype.getRecalculationDistance = function () {
        switch (this.mapState.value.mode) {
            case 'walking':
                return 15;
            case 'cycling':
                return 45;
            default:
                return 100;
        }
    };
    return MapHandler;
}());
exports.MapHandler = MapHandler;
