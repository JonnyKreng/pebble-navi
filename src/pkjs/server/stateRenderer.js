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
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.USER_Y_OFFSET = void 0;
exports.renderForState = renderForState;
var osm_js_1 = require("./osm.js");
var routing_js_1 = require("./routing.js");
var renderer_js_1 = require("./renderer.js");
var pebble_palette_js_1 = require("./pebble-palette.js");
var lastBearing;
exports.USER_Y_OFFSET = 0.85;
function renderForState(s_1, existingRoute_1) {
    return __awaiter(this, arguments, void 0, function (s, existingRoute, isBw, userVerticalOffset) {
        var center, wp, scale, wx, wy, lng, n, lat, routeError, route, nextStep, ns, mapRotation, outUserOffsetY, renderW, renderH, cosA, sinA, maxDY, centerPx, vl, vt, tx0, ty0, tx1, ty1, tilePromises, _loop_1, tx, tileResults, tiles, renderRoute, prog, ahead, rgba, pixels;
        var _a;
        if (isBw === void 0) { isBw = false; }
        if (userVerticalOffset === void 0) { userVerticalOffset = exports.USER_Y_OFFSET; }
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    center = s.currentPos || s.origin;
                    if (center && (s.panX || s.panY)) {
                        wp = (0, osm_js_1.worldPixel)(center.lat, center.lng, s.zoom);
                        scale = osm_js_1.TILE_SIZE * Math.pow(2, s.zoom);
                        wx = wp.wx - (s.panX || 0);
                        wy = wp.wy - (s.panY || 0);
                        lng = (wx / scale) * 360 - 180;
                        n = Math.PI - (2 * Math.PI * wy) / scale;
                        lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
                        center = { lat: lat, lng: lng };
                    }
                    routeError = false;
                    route = existingRoute;
                    if (!(!route && s.dest && s.origin)) return [3 /*break*/, 2];
                    return [4 /*yield*/, (0, routing_js_1.fetchRoute)(s.origin, s.dest, s.mode)];
                case 1:
                    route = (_a = (_b.sent())) !== null && _a !== void 0 ? _a : undefined;
                    if (!route)
                        routeError = true;
                    _b.label = 2;
                case 2:
                    if (route && s.currentPos) {
                        ns = (0, routing_js_1.findNextStep)(route, s.currentPos);
                        if (ns)
                            nextStep = ns;
                    }
                    if (s.bearing != null) {
                        lastBearing = s.bearing;
                    }
                    if (s.rotationMode) {
                        if (nextStep && s.currentPos) {
                            mapRotation = -(0, routing_js_1.bearingTo)(s.currentPos, nextStep.step.location);
                        }
                        else if (s.bearing != null) {
                            mapRotation = -s.bearing;
                        }
                        else if (lastBearing != null) {
                            mapRotation = -lastBearing;
                        }
                    }
                    outUserOffsetY = mapRotation != null ? s.width * userVerticalOffset : undefined;
                    renderW = s.width, renderH = s.height;
                    if (mapRotation != null) {
                        cosA = Math.abs(Math.cos((mapRotation * Math.PI) / 180));
                        sinA = Math.abs(Math.sin((mapRotation * Math.PI) / 180));
                        maxDY = outUserOffsetY != null ? Math.max(outUserOffsetY, s.height - outUserOffsetY) : s.height / 2;
                        renderW = Math.ceil(s.width * cosA + 2 * maxDY * sinA) + 1;
                        renderH = Math.ceil(s.width * sinA + 2 * maxDY * cosA) + 1;
                    }
                    centerPx = (0, osm_js_1.worldPixel)(center.lat, center.lng, s.zoom);
                    vl = centerPx.wx - renderW / 2;
                    vt = centerPx.wy - renderH / 2;
                    tx0 = Math.floor(vl / osm_js_1.TILE_SIZE);
                    ty0 = Math.floor(vt / osm_js_1.TILE_SIZE);
                    tx1 = Math.floor((vl + renderW - 1) / osm_js_1.TILE_SIZE);
                    ty1 = Math.floor((vt + renderH - 1) / osm_js_1.TILE_SIZE);
                    tilePromises = [];
                    _loop_1 = function (tx) {
                        var _loop_2 = function (ty) {
                            tilePromises.push((0, osm_js_1.getTile)(s.zoom, tx, ty).then(function (buf) { return (buf ? { tx: tx, ty: ty, buffer: buf } : null); }));
                        };
                        for (var ty = ty0; ty <= ty1; ty++) {
                            _loop_2(ty);
                        }
                    };
                    for (tx = tx0; tx <= tx1; tx++) {
                        _loop_1(tx);
                    }
                    return [4 /*yield*/, Promise.all(tilePromises)];
                case 3:
                    tileResults = _b.sent();
                    tiles = tileResults.filter(function (t) { return t !== null; });
                    renderRoute = route;
                    if (route && s.currentPos) {
                        prog = (0, routing_js_1.routeProgress)(route.coordinates, s.currentPos, route.cumDists);
                        if (prog.segIdx >= 0) {
                            ahead = route.coordinates.slice(prog.segIdx + 1);
                            ahead.unshift([s.currentPos.lng, s.currentPos.lat]);
                            if (ahead.length >= 2) {
                                renderRoute = __assign(__assign({}, route), { coordinates: ahead, distance: route.distance - prog.cumDist, duration: route.duration * ((route.distance - prog.cumDist) / route.distance) });
                            }
                        }
                    }
                    rgba = (0, renderer_js_1.renderMap)({
                        width: renderW,
                        height: renderH,
                        outputWidth: mapRotation != null ? s.width : undefined,
                        outputHeight: mapRotation != null ? s.height : undefined,
                        outputUserOffsetY: outUserOffsetY,
                        zoom: s.zoom,
                        center: center,
                        start: s.origin,
                        dest: s.dest,
                        currentPos: s.currentPos,
                        bearing: s.bearing,
                        route: renderRoute,
                        tiles: tiles,
                        userOffsetY: renderH / 2,
                        rotation: mapRotation,
                        isBw: isBw,
                    });
                    pixels = isBw
                        ? (0, pebble_palette_js_1.quantizeToPebble2Bit)(rgba, s.width, s.height, s.brightness).pixels
                        : (0, pebble_palette_js_1.quantizeToPebble)(rgba, s.width, s.height, s.brightness).pixels;
                    return [2 /*return*/, {
                            pixels: pixels,
                            route: route,
                            routeError: routeError,
                            nextStep: nextStep,
                        }];
            }
        });
    });
}
