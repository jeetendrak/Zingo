import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  color?: 'yellow' | 'green' | 'dark' | 'blue';
}

export interface MapCircle {
  lat: number;
  lng: number;
  radiusMeters: number;
  color?: string;
}

interface LeafletMapProps {
  center: [number, number];
  zoom?: number;
  markers?: MapMarker[];
  polyline?: Array<[number, number]>;
  circles?: MapCircle[];
  onPickLocation?: (lat: number, lng: number) => void;
  heightClass?: string;
}

const COLOR_HEX: Record<NonNullable<MapMarker['color']>, string> = {
  yellow: '#FFD600',
  green: '#16A34A',
  dark: '#172019',
  blue: '#2563EB',
};

export const LeafletMap: React.FC<LeafletMapProps> = ({
  center,
  zoom = 14,
  markers = [],
  polyline,
  circles = [],
  onPickLocation,
  heightClass = 'h-72',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView(center, zoom);
  }, [center[0], center[1], zoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !onPickLocation) return;

    const handler = (e: L.LeafletMouseEvent) => {
      onPickLocation(
        Math.round(e.latlng.lat * 100000) / 100000,
        Math.round(e.latlng.lng * 100000) / 100000
      );
    };
    map.on('click', handler);
    return () => {
      map.off('click', handler);
    };
  }, [onPickLocation]);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    for (const c of circles) {
      L.circle([c.lat, c.lng], {
        radius: c.radiusMeters,
        color: c.color || '#16A34A',
        fillColor: c.color || '#16A34A',
        fillOpacity: 0.12,
        weight: 2,
      }).addTo(group);
    }

    if (polyline && polyline.length >= 2) {
      L.polyline(polyline, {
        color: '#16A34A',
        weight: 4,
        dashArray: '8, 6',
      }).addTo(group);
    }

    for (const m of markers) {
      const hex = COLOR_HEX[m.color || 'green'];
      const icon = L.divIcon({
        className: 'zingo-map-pin',
        html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${hex};border:3px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.28);"></div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([m.lat, m.lng], { icon }).bindTooltip(m.label, { direction: 'top', offset: [0, -10] }).addTo(group);
    }
  }, [markers, polyline, circles]);

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden rounded-2xl border border-black/10 bg-[#EAECE4] ${heightClass}`}
    />
  );
};
