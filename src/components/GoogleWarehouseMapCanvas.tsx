import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  useMap,
  useMapsLibrary
} from '@vis.gl/react-google-maps';
import {
  GeoPoint,
  WarehouseMap,
  WarehouseStorageZone,
  WarehouseZoneType
} from '../types/inventory';
import {
  Crosshair,
  Pentagon,
  Square,
  Check,
  X,
  Undo2,
  Layers,
  Pencil,
  Maximize2,
  MousePointer2,
  Save
} from 'lucide-react';

export type GeoDrawTool =
  | null
  | 'warehouse_fence'
  | 'warehouse_box'
  | 'zone_rack_box'
  | 'zone_row_box'
  | 'zone_area_fence';

export interface DrawnGeoGeometry {
  polygon: GeoPoint[];
  shapeType: 'fence' | 'box';
  center: GeoPoint;
  widthMeters: number;
  heightMeters: number;
  areaSqMeters: number;
  suggestedPlaceName?: string;
  suggestedAddress?: string;
}

interface GoogleWarehouseMapCanvasProps {
  warehouseMaps: WarehouseMap[];
  activeWarehouse: WarehouseMap | null;
  activeZones: WarehouseStorageZone[];
  selectedZoneId: string | null;
  warehouseItemCounts: Record<string, number>;
  zoneItemCounts: Record<string, number>;
  highlightedWarehouseIds: Set<string>;
  highlightedZoneIds: Set<string>;
  isSupervisorUser: boolean;
  onSelectWarehouse: (warehouseId: string) => void;
  onSelectZone: (zoneId: string | null) => void;
  onWarehouseGeometryDrawn: (geo: DrawnGeoGeometry) => void;
  onZoneGeometryDrawn: (
    geo: DrawnGeoGeometry,
    zoneType: WarehouseZoneType
  ) => void;
  onWarehousePolygonReshaped: (
    warehouseId: string,
    polygon: GeoPoint[],
    metrics: { center: GeoPoint; widthMeters: number; heightMeters: number; areaSqMeters: number }
  ) => void;
  onZonePolygonReshaped: (zoneId: string, polygon: GeoPoint[]) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

const DEFAULT_WORK_CENTER: GeoPoint = { lat: 9.9538, lng: 98.6096 };

export function computeGeoMetrics(points: GeoPoint[]): {
  center: GeoPoint;
  widthMeters: number;
  heightMeters: number;
  areaSqMeters: number;
} {
  if (points.length === 0) {
    return { center: DEFAULT_WORK_CENTER, widthMeters: 40, heightMeters: 25, areaSqMeters: 1000 };
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let sumLat = 0;
  let sumLng = 0;

  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
    sumLat += p.lat;
    sumLng += p.lng;
  }

  const center = { lat: sumLat / points.length, lng: sumLng / points.length };
  const cosLat = Math.cos((center.lat * Math.PI) / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.max(cosLat, 0.1);

  const widthMeters = Math.max(2, Math.round((maxLng - minLng) * metersPerDegLng));
  const heightMeters = Math.max(2, Math.round((maxLat - minLat) * metersPerDegLat));

  let areaSqMeters = widthMeters * heightMeters;
  try {
    if (
      typeof google !== 'undefined' &&
      google.maps?.geometry?.spherical?.computeArea &&
      points.length >= 3
    ) {
      const path = points.map((p) => new google.maps.LatLng(p.lat, p.lng));
      areaSqMeters = Math.round(google.maps.geometry.spherical.computeArea(path));
    }
  } catch {
    // Fallback to bounding-box area
  }

  return { center, widthMeters, heightMeters, areaSqMeters };
}

function getBoxPolygon(a: GeoPoint, b: GeoPoint): GeoPoint[] {
  const north = Math.max(a.lat, b.lat);
  const south = Math.min(a.lat, b.lat);
  const east = Math.max(a.lng, b.lng);
  const west = Math.min(a.lng, b.lng);
  return [
    { lat: north, lng: west },
    { lat: north, lng: east },
    { lat: south, lng: east },
    { lat: south, lng: west }
  ];
}

// Compute a fallback visual box around a warehouse's center lat/lng if it was created before geoPolygon drawing
function getWarehouseDisplayPolygon(wh: WarehouseMap): GeoPoint[] | null {
  if (wh.geoPolygon && wh.geoPolygon.length >= 3) {
    return wh.geoPolygon;
  }
  if (wh.latitude !== undefined && wh.longitude !== undefined) {
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.max(Math.cos((wh.latitude * Math.PI) / 180), 0.1);
    const halfH = (wh.heightMeters || 25) / 2 / metersPerDegLat;
    const halfW = (wh.widthMeters || 40) / 2 / metersPerDegLng;
    return [
      { lat: wh.latitude + halfH, lng: wh.longitude - halfW },
      { lat: wh.latitude + halfH, lng: wh.longitude + halfW },
      { lat: wh.latitude - halfH, lng: wh.longitude + halfW },
      { lat: wh.latitude - halfH, lng: wh.longitude - halfW }
    ];
  }
  return null;
}

// Project a blueprint zone (x/y/w/h) onto the warehouse's geo bounding box if it doesn't yet have an explicit geoPolygon
function getZoneDisplayPolygon(
  zone: WarehouseStorageZone,
  wh: WarehouseMap
): GeoPoint[] | null {
  if (zone.geoPolygon && zone.geoPolygon.length >= 3) {
    return zone.geoPolygon;
  }
  const whPoly = getWarehouseDisplayPolygon(wh);
  if (!whPoly) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of whPoly) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  const cw = wh.canvasWidth || 1000;
  const ch = wh.canvasHeight || 620;
  const x1 = zone.x / cw;
  const x2 = (zone.x + zone.width) / cw;
  const y1 = zone.y / ch;
  const y2 = (zone.y + zone.height) / ch;

  const lngLeft = minLng + x1 * (maxLng - minLng);
  const lngRight = minLng + x2 * (maxLng - minLng);
  const latTop = maxLat - y1 * (maxLat - minLat);
  const latBottom = maxLat - y2 * (maxLat - minLat);

  return [
    { lat: latTop, lng: lngLeft },
    { lat: latTop, lng: lngRight },
    { lat: latBottom, lng: lngRight },
    { lat: latBottom, lng: lngLeft }
  ];
}

// Modern Places API (New) PlaceAutocompleteElement mounted imperatively (CF8)
const MapPlaceSearchInput: React.FC<{
  onLocationPicked: (info: { name: string; address: string; lat: number; lng: number }) => void;
}> = ({ onLocationPicked }) => {
  const map = useMap();
  const placesLibrary = useMapsLibrary('places');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onPickedRef = useRef(onLocationPicked);
  onPickedRef.current = onLocationPicked;

  useEffect(() => {
    if (!map || !placesLibrary || !containerRef.current) return;
    const PlaceAutocompleteCtor = (
      placesLibrary as unknown as { PlaceAutocompleteElement?: new () => HTMLElement }
    ).PlaceAutocompleteElement;
    if (!PlaceAutocompleteCtor) return;

    const autocomplete = new PlaceAutocompleteCtor();
    autocomplete.style.width = '100%';
    containerRef.current.innerHTML = '';
    containerRef.current.appendChild(autocomplete);

    const handleSelect = (e: Event) => {
      const event = e as any;
      const prediction = event?.placePrediction;
      if (!prediction?.toPlace) return;
      const place = prediction.toPlace();
      void place
        .fetchFields({ fields: ['location', 'viewport', 'displayName', 'formattedAddress'] })
        .then(() => {
          if (place.viewport) {
            map.fitBounds(place.viewport);
          } else if (place.location) {
            map.setCenter(place.location);
            map.setZoom(18);
          }
          if (place.location) {
            const lat =
              typeof place.location.lat === 'function' ? place.location.lat() : place.location.lat;
            const lng =
              typeof place.location.lng === 'function' ? place.location.lng() : place.location.lng;
            onPickedRef.current({
              name: place.displayName || '',
              address: place.formattedAddress || '',
              lat,
              lng
            });
          }
        })
        .catch((err: unknown) => {
          const msg = String(err || '');
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          console.warn('Place search error:', err);
        });
    };

    autocomplete.addEventListener('gmp-select', handleSelect);
    return () => {
      autocomplete.removeEventListener('gmp-select', handleSelect);
      if (containerRef.current) containerRef.current.innerHTML = '';
    };
  }, [map, placesLibrary]);

  return (
    <div
      ref={containerRef}
      className="w-56 sm:w-64 min-h-[36px] rounded-lg overflow-hidden bg-white border border-slate-200"
      title="Search real work site or address on Google Maps"
    />
  );
};

// Inner Map Controller using useMap() for overlays & custom zero-legacy drawing
const GoogleMapInner: React.FC<
  GoogleWarehouseMapCanvasProps & {
    mapTypeId: 'hybrid' | 'satellite' | 'roadmap';
    setMapTypeId: React.Dispatch<React.SetStateAction<'hybrid' | 'satellite' | 'roadmap'>>;
  }
> = ({
  warehouseMaps,
  activeWarehouse,
  activeZones,
  selectedZoneId,
  warehouseItemCounts,
  zoneItemCounts,
  highlightedWarehouseIds,
  highlightedZoneIds,
  isSupervisorUser,
  onSelectWarehouse,
  onSelectZone,
  onWarehouseGeometryDrawn,
  onZoneGeometryDrawn,
  onWarehousePolygonReshaped,
  onZonePolygonReshaped,
  showToast,
  mapTypeId,
  setMapTypeId
}) => {
  const map = useMap();
  const geometryLib = useMapsLibrary('geometry');

  const [drawTool, setDrawTool] = useState<GeoDrawTool>(null);
  const [fenceVertices, setFenceVertices] = useState<GeoPoint[]>([]);
  const [boxFirstCorner, setBoxFirstCorner] = useState<GeoPoint | null>(null);
  const [reshapingTarget, setReshapingTarget] = useState<
    { kind: 'warehouse'; id: string } | { kind: 'zone'; id: string } | null
  >(null);
  const [lastSearchedPlace, setLastSearchedPlace] = useState<{
    name: string;
    address: string;
  } | null>(null);
  const [isLocatingUser, setIsLocatingUser] = useState(false);

  // Refs for imperative Google Maps overlays (NEVER store overlays in useState!)
  const warehousePolygonsRef = useRef<Record<string, google.maps.Polygon>>({});
  const zonePolygonsRef = useRef<Record<string, google.maps.Polygon>>({});
  const previewPolygonRef = useRef<google.maps.Polygon | null>(null);
  const previewPolylineRef = useRef<google.maps.Polyline | null>(null);
  const previewBoxRef = useRef<google.maps.Polygon | null>(null);
  const lastFittedWarehouseIdRef = useRef<string | null>(null);

  // Keep latest callbacks/state in refs for native map listeners
  const drawToolRef = useRef<GeoDrawTool>(drawTool);
  drawToolRef.current = drawTool;
  const fenceVerticesRef = useRef<GeoPoint[]>(fenceVertices);
  fenceVerticesRef.current = fenceVertices;
  const boxFirstCornerRef = useRef<GeoPoint | null>(boxFirstCorner);
  boxFirstCornerRef.current = boxFirstCorner;
  const lastSearchedPlaceRef = useRef(lastSearchedPlace);
  lastSearchedPlaceRef.current = lastSearchedPlace;
  const callbacksRef = useRef({
    onSelectWarehouse,
    onSelectZone,
    onWarehouseGeometryDrawn,
    onZoneGeometryDrawn,
    onWarehousePolygonReshaped,
    onZonePolygonReshaped,
    showToast
  });
  callbacksRef.current = {
    onSelectWarehouse,
    onSelectZone,
    onWarehouseGeometryDrawn,
    onZoneGeometryDrawn,
    onWarehousePolygonReshaped,
    onZonePolygonReshaped,
    showToast
  };

  const clearPreviewOverlays = useCallback(() => {
    if (previewPolygonRef.current) {
      previewPolygonRef.current.setMap(null);
      previewPolygonRef.current = null;
    }
    if (previewPolylineRef.current) {
      previewPolylineRef.current.setMap(null);
      previewPolylineRef.current = null;
    }
    if (previewBoxRef.current) {
      previewBoxRef.current.setMap(null);
      previewBoxRef.current = null;
    }
  }, []);

  const cancelDrawing = useCallback(() => {
    clearPreviewOverlays();
    setDrawTool(null);
    setFenceVertices([]);
    setBoxFirstCorner(null);
    if (map) {
      map.setOptions({ draggableCursor: null });
    }
  }, [clearPreviewOverlays, map]);

  const finishPolygonDrawing = useCallback(
    (points: GeoPoint[], tool: GeoDrawTool, shapeType: 'fence' | 'box') => {
      if (points.length < 3) {
        callbacksRef.current.showToast('Click at least 3 corner points on the map to finish the fence', 'info');
        return;
      }
      const metrics = computeGeoMetrics(points);
      const geo: DrawnGeoGeometry = {
        polygon: points.slice(0, 40),
        shapeType,
        ...metrics,
        suggestedPlaceName: lastSearchedPlaceRef.current?.name,
        suggestedAddress: lastSearchedPlaceRef.current?.address
      };

      clearPreviewOverlays();
      setDrawTool(null);
      setFenceVertices([]);
      setBoxFirstCorner(null);
      if (map) map.setOptions({ draggableCursor: null });

      if (tool === 'warehouse_fence' || tool === 'warehouse_box') {
        callbacksRef.current.onWarehouseGeometryDrawn(geo);
      } else if (tool === 'zone_rack_box') {
        callbacksRef.current.onZoneGeometryDrawn(geo, 'rack');
      } else if (tool === 'zone_row_box') {
        callbacksRef.current.onZoneGeometryDrawn(geo, 'row');
      } else if (tool === 'zone_area_fence') {
        callbacksRef.current.onZoneGeometryDrawn(geo, 'yard');
      }
    },
    [clearPreviewOverlays, map]
  );

  // Sync mapTypeId imperatively when toggled
  useEffect(() => {
    if (!map) return;
    map.setMapTypeId(mapTypeId);
  }, [map, mapTypeId]);

  // Fit bounds when user selects a different warehouse
  const fitWarehouseBounds = useCallback(
    (wh: WarehouseMap) => {
      if (!map) return;
      const poly = getWarehouseDisplayPolygon(wh);
      if (poly && poly.length >= 3) {
        const bounds = new google.maps.LatLngBounds();
        poly.forEach((p) => bounds.extend(p));
        map.fitBounds(bounds, 56);
      } else if (wh.latitude !== undefined && wh.longitude !== undefined) {
        map.panTo({ lat: wh.latitude, lng: wh.longitude });
        map.setZoom(19);
      }
    },
    [map]
  );

  useEffect(() => {
    if (!map || !activeWarehouse) return;
    if (lastFittedWarehouseIdRef.current !== activeWarehouse.id) {
      lastFittedWarehouseIdRef.current = activeWarehouse.id;
      fitWarehouseBounds(activeWarehouse);
    }
  }, [map, activeWarehouse?.id, fitWarehouseBounds]);

  // Fit all warehouses button helper
  const handleFitAllWarehouses = () => {
    if (!map) return;
    const bounds = new google.maps.LatLngBounds();
    let count = 0;
    warehouseMaps.forEach((wh) => {
      const poly = getWarehouseDisplayPolygon(wh);
      if (poly) {
        poly.forEach((p) => bounds.extend(p));
        count++;
      }
    });
    if (count > 0) {
      map.fitBounds(bounds, 60);
    } else {
      map.panTo(DEFAULT_WORK_CENTER);
      map.setZoom(18);
    }
  };

  const handleFlyToMyGps = () => {
    if (!navigator.geolocation || !map) {
      showToast('GPS location is not available on this device', 'error');
      return;
    }
    setIsLocatingUser(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        map.panTo({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        map.setZoom(19);
        setIsLocatingUser(false);
        showToast('Centered map on your current work location', 'success');
      },
      () => {
        setIsLocatingUser(false);
        showToast('Unable to read GPS location. Check browser location permissions.', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Sync Warehouse Polygons on the real Google Map
  useEffect(() => {
    if (!map) return;

    // Remove old warehouse polygons
    Object.values(warehousePolygonsRef.current).forEach((p) => {
      google.maps.event.clearInstanceListeners(p);
      p.setMap(null);
    });
    warehousePolygonsRef.current = {};

    warehouseMaps.forEach((wh) => {
      const path = getWarehouseDisplayPolygon(wh);
      if (!path) return;
      const isSelected = wh.id === activeWarehouse?.id;
      const isHighlighted = highlightedWarehouseIds.has(wh.id);
      const isReshaping =
        reshapingTarget?.kind === 'warehouse' && reshapingTarget.id === wh.id;
      const strokeColor = isHighlighted
        ? '#f59e0b'
        : wh.color || (isSelected ? '#2563eb' : '#0ea5e9');

      const poly = new google.maps.Polygon({
        map,
        paths: path,
        strokeColor,
        strokeOpacity: 0.95,
        strokeWeight: isSelected ? 3.5 : 2.5,
        fillColor: strokeColor,
        fillOpacity: isSelected ? 0.12 : 0.22,
        clickable: !drawTool,
        editable: isReshaping,
        draggable: isReshaping,
        zIndex: isSelected ? 10 : 5
      });

      poly.addListener('click', (ev: google.maps.MapMouseEvent) => {
        // If actively drawing inside a warehouse, pass the click to map click handler instead
        if (drawToolRef.current) {
          if (ev.latLng) google.maps.event.trigger(map, 'click', ev);
          return;
        }
        callbacksRef.current.onSelectWarehouse(wh.id);
        callbacksRef.current.onSelectZone(null);
      });

      warehousePolygonsRef.current[wh.id] = poly;
    });

    return () => {
      Object.values(warehousePolygonsRef.current).forEach((p) => {
        google.maps.event.clearInstanceListeners(p);
        p.setMap(null);
      });
      warehousePolygonsRef.current = {};
    };
  }, [
    map,
    warehouseMaps,
    activeWarehouse?.id,
    highlightedWarehouseIds,
    reshapingTarget,
    drawTool
  ]);

  // Sync Inside-Warehouse Rack / Row / Box Polygons on the real Google Map
  useEffect(() => {
    if (!map) return;

    Object.values(zonePolygonsRef.current).forEach((p) => {
      google.maps.event.clearInstanceListeners(p);
      p.setMap(null);
    });
    zonePolygonsRef.current = {};

    if (!activeWarehouse) return;

    activeZones.forEach((zone) => {
      const path = getZoneDisplayPolygon(zone, activeWarehouse);
      if (!path) return;
      const isSelected = zone.id === selectedZoneId;
      const isHighlighted = highlightedZoneIds.has(zone.id);
      const isReshaping =
        reshapingTarget?.kind === 'zone' && reshapingTarget.id === zone.id;
      const isAisle = zone.zoneType === 'aisle';
      const strokeColor = isHighlighted
        ? '#f59e0b'
        : isSelected
        ? '#ffffff'
        : zone.color || '#2563eb';

      const poly = new google.maps.Polygon({
        map,
        paths: path,
        strokeColor,
        strokeOpacity: 0.98,
        strokeWeight: isSelected ? 3.5 : 2,
        fillColor: zone.color || '#2563eb',
        fillOpacity: isAisle ? 0.14 : isSelected ? 0.55 : 0.36,
        clickable: !drawTool,
        editable: isReshaping,
        draggable: isReshaping,
        zIndex: isSelected ? 40 : 25
      });

      poly.addListener('click', (ev: google.maps.MapMouseEvent) => {
        if (drawToolRef.current) {
          if (ev.latLng) google.maps.event.trigger(map, 'click', ev);
          return;
        }
        callbacksRef.current.onSelectZone(zone.id);
      });

      zonePolygonsRef.current[zone.id] = poly;
    });

    return () => {
      Object.values(zonePolygonsRef.current).forEach((p) => {
        google.maps.event.clearInstanceListeners(p);
        p.setMap(null);
      });
      zonePolygonsRef.current = {};
    };
  }, [
    map,
    activeWarehouse,
    activeZones,
    selectedZoneId,
    highlightedZoneIds,
    reshapingTarget,
    drawTool
  ]);

  // Custom Zero-Legacy Drawing Listeners (Fence Polygon & 2-Click Box)
  useEffect(() => {
    if (!map) return;

    if (!drawTool) {
      map.setOptions({ draggableCursor: null });
      clearPreviewOverlays();
      return;
    }

    map.setOptions({ draggableCursor: 'crosshair' });
    const isBoxMode =
      drawTool === 'warehouse_box' ||
      drawTool === 'zone_rack_box' ||
      drawTool === 'zone_row_box';

    const previewColor =
      drawTool === 'warehouse_fence' || drawTool === 'warehouse_box'
        ? '#38bdf8'
        : drawTool === 'zone_rack_box'
        ? '#3b82f6'
        : drawTool === 'zone_row_box'
        ? '#14b8a6'
        : '#f59e0b';

    const handleClick = (ev: google.maps.MapMouseEvent) => {
      if (!ev.latLng) return;
      const pt: GeoPoint = { lat: ev.latLng.lat(), lng: ev.latLng.lng() };

      if (isBoxMode) {
        if (!boxFirstCornerRef.current) {
          boxFirstCornerRef.current = pt;
          setBoxFirstCorner(pt);
          previewBoxRef.current = new google.maps.Polygon({
            map,
            paths: getBoxPolygon(pt, pt),
            strokeColor: previewColor,
            strokeWeight: 2.5,
            fillColor: previewColor,
            fillOpacity: 0.28,
            clickable: false,
            zIndex: 80
          });
        } else {
          const boxPts = getBoxPolygon(boxFirstCornerRef.current, pt);
          finishPolygonDrawing(boxPts, drawToolRef.current, 'box');
        }
        return;
      }

      // Polygon / Fence mode: append vertex
      const next = [...fenceVerticesRef.current, pt];
      fenceVerticesRef.current = next;
      setFenceVertices(next);

      if (!previewPolygonRef.current) {
        previewPolygonRef.current = new google.maps.Polygon({
          map,
          paths: next,
          strokeColor: previewColor,
          strokeWeight: 2.5,
          fillColor: previewColor,
          fillOpacity: 0.25,
          clickable: false,
          zIndex: 80
        });
      } else {
        previewPolygonRef.current.setPath(next);
      }

      if (!previewPolylineRef.current) {
        previewPolylineRef.current = new google.maps.Polyline({
          map,
          path: next,
          strokeColor: '#ffffff',
          strokeWeight: 2,
          clickable: false,
          zIndex: 81
        });
      } else {
        previewPolylineRef.current.setPath(next);
      }
    };

    const handleMouseMove = (ev: google.maps.MapMouseEvent) => {
      if (!ev.latLng) return;
      const cur: GeoPoint = { lat: ev.latLng.lat(), lng: ev.latLng.lng() };

      if (isBoxMode && boxFirstCornerRef.current && previewBoxRef.current) {
        previewBoxRef.current.setPath(getBoxPolygon(boxFirstCornerRef.current, cur));
      } else if (!isBoxMode && fenceVerticesRef.current.length > 0) {
        const previewPath = [...fenceVerticesRef.current, cur];
        previewPolygonRef.current?.setPath(previewPath);
        previewPolylineRef.current?.setPath(previewPath);
      }
    };

    const handleDblClick = (ev: google.maps.MapMouseEvent) => {
      if (isBoxMode) return;
      ev.domEvent?.preventDefault?.();
      ev.domEvent?.stopPropagation?.();
      if (fenceVerticesRef.current.length >= 3) {
        finishPolygonDrawing(fenceVerticesRef.current, drawToolRef.current, 'fence');
      }
    };

    const clickListener = map.addListener('click', handleClick);
    const moveListener = map.addListener('mousemove', handleMouseMove);
    const dblClickListener = map.addListener('dblclick', handleDblClick);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelDrawing();
      } else if (e.key === 'Enter' && !isBoxMode && fenceVerticesRef.current.length >= 3) {
        finishPolygonDrawing(fenceVerticesRef.current, drawToolRef.current, 'fence');
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      google.maps.event.removeListener(clickListener);
      google.maps.event.removeListener(moveListener);
      google.maps.event.removeListener(dblClickListener);
      window.removeEventListener('keydown', handleKeyDown);
      map.setOptions({ draggableCursor: null });
    };
  }, [map, drawTool, clearPreviewOverlays, finishPolygonDrawing, cancelDrawing]);

  // Save reshaped polygon vertices back to parent
  const handleCommitReshape = () => {
    if (!reshapingTarget) return;
    if (reshapingTarget.kind === 'warehouse') {
      const poly = warehousePolygonsRef.current[reshapingTarget.id];
      if (poly) {
        const path = poly
          .getPath()
          .getArray()
          .map((ll) => ({ lat: ll.lat(), lng: ll.lng() }))
          .slice(0, 40);
        if (path.length >= 3) {
          onWarehousePolygonReshaped(reshapingTarget.id, path, computeGeoMetrics(path));
        }
      }
    } else {
      const poly = zonePolygonsRef.current[reshapingTarget.id];
      if (poly) {
        const path = poly
          .getPath()
          .getArray()
          .map((ll) => ({ lat: ll.lat(), lng: ll.lng() }))
          .slice(0, 40);
        if (path.length >= 3) {
          onZonePolygonReshaped(reshapingTarget.id, path);
        }
      }
    }
    setReshapingTarget(null);
  };

  // Compute label marker anchor centers
  const warehouseAnchors = useMemo(
    () =>
      warehouseMaps
        .map((wh) => {
          const poly = getWarehouseDisplayPolygon(wh);
          if (!poly) return null;
          const metrics = computeGeoMetrics(poly);
          return { wh, center: metrics.center, areaSqMeters: wh.areaSqMeters || metrics.areaSqMeters };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
    [warehouseMaps]
  );

  const zoneAnchors = useMemo(() => {
    if (!activeWarehouse) return [];
    return activeZones
      .map((zone) => {
        const poly = getZoneDisplayPolygon(zone, activeWarehouse);
        if (!poly) return null;
        return { zone, center: computeGeoMetrics(poly).center };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [activeWarehouse, activeZones]);

  // Guarantee geometryLib is referenced cleanly
  void geometryLib;

  return (
    <div className="space-y-2.5">
      {/* Real Google Maps Top Control & Drawing Toolbar */}
      <div className="px-3.5 py-2.5 bg-slate-900 text-white rounded-xl flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <MapPlaceSearchInput
            onLocationPicked={(loc) => {
              setLastSearchedPlace({ name: loc.name, address: loc.address });
            }}
          />
          <button
            type="button"
            onClick={handleFlyToMyGps}
            disabled={isLocatingUser}
            className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            title="Jump to your current work GPS location"
          >
            <Crosshair className={`w-3.5 h-3.5 text-cyan-400 ${isLocatingUser ? 'animate-spin' : ''}`} />
            <span>My Work GPS</span>
          </button>

          <button
            type="button"
            onClick={handleFitAllWarehouses}
            className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            title="Zoom to view all warehouses on the map"
          >
            <Maximize2 className="w-3.5 h-3.5 text-slate-300" />
            <span>All Sites</span>
          </button>
        </div>

        {/* Map Layer Toggle: Hybrid Satellite / Pure Satellite / Road */}
        <div className="flex items-center bg-slate-800 p-0.5 rounded-lg border border-slate-700 text-[11px] font-semibold">
          {(
            [
              { id: 'hybrid', label: 'Satellite + Labels' },
              { id: 'satellite', label: 'Satellite' },
              { id: 'roadmap', label: 'Map' }
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMapTypeId(opt.id)}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mapTypeId === opt.id ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Drawing Actions Bar (Supervisors & Admins) */}
      {isSupervisorUser && (
        <div className="px-3.5 py-2.5 bg-indigo-50/80 border border-indigo-200 rounded-xl flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={cancelDrawing}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                !drawTool && !reshapingTarget
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span>Click &amp; Inspect</span>
            </button>

            <span className="h-5 w-px bg-indigo-200 mx-0.5 hidden sm:inline-block" />

            {/* Draw New Warehouse on Real Map */}
            <button
              type="button"
              onClick={() => {
                setReshapingTarget(null);
                cancelDrawing();
                setDrawTool('warehouse_fence');
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                drawTool === 'warehouse_fence'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-white text-sky-900 border-sky-300 hover:bg-sky-50'
              }`}
              title="Click corner points along your real warehouse or yard perimeter fence"
            >
              <Pentagon className="w-3.5 h-3.5" />
              <span>Draw Warehouse Fence</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setReshapingTarget(null);
                cancelDrawing();
                setDrawTool('warehouse_box');
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                drawTool === 'warehouse_box'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-blue-900 border-blue-300 hover:bg-blue-50'
              }`}
              title="Click two opposite corners on the satellite map to create a warehouse box"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Draw Warehouse Box</span>
            </button>

            {/* Inside Active Warehouse: Draw Rack / Row / Box */}
            {activeWarehouse && (
              <>
                <span className="h-5 w-px bg-indigo-200 mx-0.5 hidden sm:inline-block" />
                <span className="text-[11px] font-bold text-indigo-900 px-1">
                  Inside {activeWarehouse.code}:
                </span>

                <button
                  type="button"
                  onClick={() => {
                    setReshapingTarget(null);
                    cancelDrawing();
                    setDrawTool('zone_rack_box');
                    fitWarehouseBounds(activeWarehouse);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                    drawTool === 'zone_rack_box'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-indigo-900 border-indigo-300 hover:bg-indigo-50'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>+ Rack Box</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setReshapingTarget(null);
                    cancelDrawing();
                    setDrawTool('zone_row_box');
                    fitWarehouseBounds(activeWarehouse);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                    drawTool === 'zone_row_box'
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white text-teal-900 border-teal-300 hover:bg-teal-50'
                  }`}
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>+ Row Box</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setReshapingTarget(null);
                    cancelDrawing();
                    setDrawTool('zone_area_fence');
                    fitWarehouseBounds(activeWarehouse);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                    drawTool === 'zone_area_fence'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-50'
                  }`}
                >
                  <Pentagon className="w-3.5 h-3.5" />
                  <span>+ Area Fence</span>
                </button>
              </>
            )}
          </div>

          {/* Reshape Selected Warehouse or Rack/Row */}
          <div className="flex items-center gap-1.5 shrink-0">
            {reshapingTarget ? (
              <>
                <button
                  type="button"
                  onClick={() => setReshapingTarget(null)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-600 border border-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCommitReshape}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Reshaped Boundary</span>
                </button>
              </>
            ) : (
              <>
                {selectedZoneId ? (
                  <button
                    type="button"
                    onClick={() => {
                      cancelDrawing();
                      setReshapingTarget({ kind: 'zone', id: selectedZoneId });
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 inline-flex items-center gap-1 cursor-pointer"
                    title="Drag corners of selected rack/row directly on the Google Map"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Reshape Rack/Row</span>
                  </button>
                ) : activeWarehouse ? (
                  <button
                    type="button"
                    onClick={() => {
                      cancelDrawing();
                      setReshapingTarget({ kind: 'warehouse', id: activeWarehouse.id });
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 inline-flex items-center gap-1 cursor-pointer"
                    title="Drag corners of warehouse fence directly on the Google Map"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Reshape Warehouse</span>
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      )}

      {/* Active Drawing Guidance Banner */}
      {drawTool && (
        <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 flex-wrap text-xs text-amber-950">
          <span className="font-semibold">
            {drawTool === 'warehouse_fence' &&
              `Drawing Warehouse Fence: Click corners along the warehouse/yard perimeter (${fenceVertices.length} points). Double-click or click Finish when done.`}
            {drawTool === 'warehouse_box' &&
              (boxFirstCorner
                ? 'Drawing Warehouse Box: Click the opposite corner to complete the warehouse rectangle.'
                : 'Drawing Warehouse Box: Click the first corner of your warehouse on the satellite map.')}
            {drawTool === 'zone_rack_box' &&
              (boxFirstCorner
                ? `Drawing Rack Box inside ${activeWarehouse?.code}: Click the opposite corner to complete the rack.`
                : `Drawing Rack Box inside ${activeWarehouse?.code}: Click the first corner of the rack on the map.`)}
            {drawTool === 'zone_row_box' &&
              (boxFirstCorner
                ? `Drawing Row Box inside ${activeWarehouse?.code}: Click the opposite corner to complete the row.`
                : `Drawing Row Box inside ${activeWarehouse?.code}: Click the first corner of the storage row.`)}
            {drawTool === 'zone_area_fence' &&
              `Drawing Area Fence inside ${activeWarehouse?.code}: Click corners of the storage bay/yard (${fenceVertices.length} points).`}
          </span>

          <div className="flex items-center gap-1.5">
            {(drawTool === 'warehouse_fence' || drawTool === 'zone_area_fence') && (
              <>
                {fenceVertices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = fenceVertices.slice(0, -1);
                      setFenceVertices(next);
                      fenceVerticesRef.current = next;
                      previewPolygonRef.current?.setPath(next);
                      previewPolylineRef.current?.setPath(next);
                    }}
                    className="px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Undo2 className="w-3 h-3" />
                    <span>Undo Point</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={fenceVertices.length < 3}
                  onClick={() => finishPolygonDrawing(fenceVertices, drawTool, 'fence')}
                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Finish Fence ({fenceVertices.length})</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={cancelDrawing}
              className="px-2.5 py-1 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      )}

      {/* Explicit-Height Google Maps Container (CF2) */}
      <div className="relative w-full h-[540px] sm:h-[600px] rounded-xl overflow-hidden border border-slate-300 bg-slate-900">
        <GoogleMap
          defaultCenter={
            activeWarehouse?.latitude !== undefined && activeWarehouse?.longitude !== undefined
              ? { lat: activeWarehouse.latitude, lng: activeWarehouse.longitude }
              : DEFAULT_WORK_CENTER
          }
          defaultZoom={18}
          mapTypeId={mapTypeId}
          mapId="DEMO_MAP_ID"
          gestureHandling="greedy"
          disableDoubleClickZoom={Boolean(drawTool)}
          streetViewControl={false}
          fullscreenControl={true}
          mapTypeControl={false}
          {...({ internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'] } as Record<string, unknown>)}
          style={{ width: '100%', height: '100%' }}
        >
          {/* Floating Warehouse Label Badges (AdvancedMarker) */}
          {!drawTool &&
            warehouseAnchors.map(({ wh, center }) => {
              const isSelected = wh.id === activeWarehouse?.id;
              const count = warehouseItemCounts[wh.id] || 0;
              const isHit = highlightedWarehouseIds.has(wh.id);
              return (
                <AdvancedMarker
                  key={`wh-marker-${wh.id}`}
                  position={center}
                  zIndex={isSelected ? 50 : 20}
                  onClick={() => {
                    onSelectWarehouse(wh.id);
                    onSelectZone(null);
                    fitWarehouseBounds(wh);
                  }}
                >
                  <div
                    className={`px-2.5 py-1 rounded-lg border shadow-md text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-transform hover:scale-105 ${
                      isHit
                        ? 'bg-amber-500 text-white border-amber-200'
                        : isSelected
                        ? 'bg-slate-900/95 text-white border-cyan-400'
                        : 'bg-white/95 text-slate-900 border-slate-300'
                    }`}
                  >
                    <span className="font-mono text-[10px] opacity-85">{wh.code}</span>
                    <span>{wh.name}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[10px] tabular-nums ${
                        isSelected || isHit
                          ? 'bg-white/20 text-white'
                          : 'bg-indigo-600 text-white'
                      }`}
                    >
                      {count}
                    </span>
                  </div>
                </AdvancedMarker>
              );
            })}

          {/* Floating Rack / Row / Box Label Badges Inside Selected Warehouse */}
          {!drawTool &&
            activeWarehouse &&
            zoneAnchors.map(({ zone, center }) => {
              if (zone.zoneType === 'aisle') return null;
              const isSelected = zone.id === selectedZoneId;
              const count = zoneItemCounts[zone.id] || 0;
              const isHit = highlightedZoneIds.has(zone.id);
              return (
                <AdvancedMarker
                  key={`zone-marker-${zone.id}`}
                  position={center}
                  zIndex={isSelected ? 70 : 45}
                  onClick={() => onSelectZone(zone.id)}
                >
                  <div
                    className={`px-2 py-0.5 rounded-md border shadow-sm text-[10px] font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                      isHit
                        ? 'bg-amber-500 text-white border-white'
                        : isSelected
                        ? 'bg-indigo-700 text-white border-white ring-2 ring-indigo-300'
                        : 'bg-slate-900/85 text-white border-white/60 hover:bg-slate-900'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: zone.color }}
                    />
                    <span className="font-mono">{zone.code}</span>
                    <span className="opacity-90 font-mono tabular-nums">({count})</span>
                  </div>
                </AdvancedMarker>
              );
            })}

          {/* Vertex Pins while actively drawing a fence */}
          {fenceVertices.map((pt, idx) => (
            <AdvancedMarker key={`draw-pt-${idx}`} position={pt} zIndex={90}>
              <div
                onClick={() => {
                  if (idx === 0 && fenceVertices.length >= 3 && drawTool) {
                    finishPolygonDrawing(fenceVertices, drawTool, 'fence');
                  }
                }}
                className={`w-4 h-4 rounded-full border-2 border-white shadow-md flex items-center justify-center text-[9px] font-bold text-white ${
                  idx === 0 && fenceVertices.length >= 3
                    ? 'bg-emerald-500 cursor-pointer scale-125'
                    : 'bg-sky-500'
                }`}
                title={idx === 0 && fenceVertices.length >= 3 ? 'Click to close fence' : `Point ${idx + 1}`}
              >
                {idx + 1}
              </div>
            </AdvancedMarker>
          ))}
        </GoogleMap>
      </div>
    </div>
  );
};

export const GoogleWarehouseMapCanvas: React.FC<GoogleWarehouseMapCanvasProps> = (props) => {
  const apiKey =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_GOOGLE_MAPS_API_KEY ||
    (typeof process !== 'undefined' ? process.env?.GOOGLE_MAPS_PLATFORM_KEY : undefined);
  const [mapTypeId, setMapTypeId] = useState<'hybrid' | 'satellite' | 'roadmap'>('hybrid');

  if (!apiKey) {
    return (
      <div className="p-8 rounded-xl border border-amber-200 bg-amber-50 text-center space-y-2">
        <div className="text-sm font-bold text-amber-950">
          Google Maps API Key Not Configured
        </div>
        <p className="text-xs text-amber-800 max-w-md mx-auto">
          Set <code className="font-mono bg-amber-100 px-1.5 py-0.5 rounded">VITE_GOOGLE_MAPS_API_KEY</code> in your environment secrets to enable real satellite Google Maps warehouse drawing, or switch to the Indoor Blueprint View.
        </p>
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={apiKey}
      libraries={['geometry', 'marker', 'places']}
      language="en"
      region="TH"
    >
      <GoogleMapInner {...props} mapTypeId={mapTypeId} setMapTypeId={setMapTypeId} />
    </APIProvider>
  );
};
