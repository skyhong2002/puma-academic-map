import L from 'leaflet';
import { institutionShortName } from './emblems.js';
import { locatedUnit } from './unit-locations.js';

const format = new Intl.NumberFormat('zh-TW');

class HeatIcon extends L.DivIcon {
  createIcon(previous) {
    const element = super.createIcon(previous);
    element.title = this.options.label;
    element.setAttribute('aria-label', this.options.label);
    return element;
  }
}

function circle(groups, zoom) {
  const count = new Set(groups.flatMap(({ people }) => people)).size;
  const institutions = new Map(groups.map(({ point }) => [JSON.stringify([point.country, point.institution]), point.institution]));
  const diameter = Math.min(62, Math.round(20 + 5 * Math.log2(count) + 4 * Math.max(0, zoom - 10)));
  const isDot = count === 1 && groups.length === 1;
  const name = institutions.size === 1 ? institutions.values().next().value : `${format.format(institutions.size)} 所機構`;
  const countLabel = format.format(count);
  const content = document.createElement('span');
  content.className = 'atlas-heat-circle__content';
  if (!isDot) {
    const total = document.createElement('strong');
    total.textContent = countLabel;
    content.append(total);
    if (diameter >= 56) {
      const detail = document.createElement('small');
      detail.textContent = institutions.size === 1 ? institutionShortName(name) : name;
      content.append(detail);
    }
  }
  return new HeatIcon({
    className: `atlas-heat-circle${isDot ? ' is-dot' : ''}`,
    html: content, iconSize: [diameter, diameter], label: `${name}：${countLabel} 位署名者`,
  });
}

function densitySurface(map, name, colors, { sensitivity = 1, opacity = .64, radiusScale = 1 } = {}) {
  const pane = map.createPane(name);
  pane.classList.add('atlas-heat-pane');
  pane.setAttribute('aria-hidden', 'true');
  pane.hidden = true;
  const canvas = document.createElement('canvas');
  canvas.className = 'leaflet-zoom-animated';
  pane.append(canvas);
  const context = canvas.getContext('2d');
  const paletteCanvas = document.createElement('canvas');
  paletteCanvas.width = 256;
  paletteCanvas.height = 1;
  const paletteContext = paletteCanvas.getContext('2d');
  const gradient = paletteContext.createLinearGradient(0, 0, 256, 0);
  colors.forEach((color, index) => gradient.addColorStop(index === colors.length - 1 ? 1 : .33 * index, color));
  paletteContext.fillStyle = gradient;
  paletteContext.fillRect(0, 0, 256, 1);
  const palette = paletteContext.getImageData(0, 0, 256, 1).data;
  const padding = 80;
  let paintedAt;
  let paintedZoom;
  function align(center, zoom) {
    if (pane.hidden || !paintedAt) return;
    const origin = map.project(center, zoom).subtract(map.getSize().divideBy(2))
      .subtract(map.containerPointToLayerPoint([0, 0])).round();
    const offset = map.project(paintedAt, zoom).subtract(origin);
    L.DomUtil.setTransform(canvas, offset, map.getZoomScale(zoom, paintedZoom));
  }
  map.on('zoomanim', ({ center, zoom }) => align(center, zoom));
  map.on('zoom', () => align(map.getCenter(), map.getZoom()));

  return (visible, zoom, locations) => {
    pane.hidden = !visible;
    if (!visible) return;
    const size = map.getSize();
    if (!size.x || !size.y) return;
    const corner = L.point(-padding, -padding);
    paintedAt = map.containerPointToLatLng(corner);
    paintedZoom = zoom;
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint(corner));
    const width = Math.ceil((size.x + 2 * padding) / 2);
    const height = Math.ceil((size.y + 2 * padding) / 2);
    canvas.style.width = `${width * 2}px`;
    canvas.style.height = `${height * 2}px`;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const radius = Math.round(radiusScale * Math.max(22, 36 - Math.round(Math.max(0, zoom - 7) * 1.7)));
    const radiusSquared = radius ** 2;
    const field = new Float32Array(width * height);
    for (const { at, weight } of locations) {
      const screen = map.latLngToContainerPoint(at);
      const x = Math.round((screen.x + padding) / 2);
      const y = Math.round((screen.y + padding) / 2);
      if (x < -radius || y < -radius || x > width + radius || y > height + radius) continue;
      for (let row = Math.max(0, y - radius); row < Math.min(height, y + radius); row++) {
        const vertical = (row - y) ** 2;
        const offset = row * width;
        for (let col = Math.max(0, x - radius); col < Math.min(width, x + radius); col++) {
          const distance = ((col - x) ** 2 + vertical) / radiusSquared;
          if (distance < 1) field[offset + col] += weight * (1 - distance) ** 2;
        }
      }
    }
    const reference = sensitivity * Math.max(10, 72 * .77 ** Math.max(0, zoom - 5));
    const raster = context.createImageData(width, height);
    for (let index = 0; index < field.length; index++) {
      if (!field[index]) continue;
      const intensity = Math.round(255 * (1 - Math.exp(-field[index] / reference)) ** .78);
      const color = intensity * 4;
      raster.data.set(palette.subarray(color, color + 3), index * 4);
      raster.data[index * 4 + 3] = Math.round(intensity * opacity);
    }
    context.putImageData(raster, 0, 0);
  };
}

function heatPoint(point, count) {
  return { at: L.latLng(point.lat, point.lon), weight: Math.sqrt(count) };
}

function commentPoints(groups, commentedPeople, detailed) {
  const places = new Map();
  for (const group of groups) {
    for (const person of group.people) {
      if (!commentedPeople.has(person)) continue;
      const point = (detailed && locatedUnit(person, group.point)) || group.point;
      const key = `${point.lat},${point.lon}`;
      if (!places.has(key)) places.set(key, { point, people: new Set() });
      places.get(key).people.add(person);
    }
  }
  return Array.from(places.values(), ({ point, people }) => heatPoint(point, people.size));
}

export function createHeatLayer(map, groups, { campusZoom, unitZoom, onCampus }) {
  const stage = map.getContainer().parentElement;
  const draw = densitySurface(map, 'signature-density', ['#ffd66c', '#fb9f35', '#e95426', '#aa2635']);
  const locations = groups.map(({ point, people }) => heatPoint(point, people.length));
  const drawComments = densitySurface(map, 'comment-density', ['#fff8ad', '#fff05b', '#ffe334', '#f6cc00'], {
    sensitivity: .035, opacity: .82, radiusScale: .75,
  });
  let active = false;
  let campusComments = [];
  let detailedComments = [];
  function updateComments(zoom) {
    const points = zoom >= unitZoom ? detailedComments : campusComments;
    drawComments(active && points.length > 0, zoom, points);
  }
  let iconZoom;
  const clusters = L.markerClusterGroup({
    maxClusterRadius: 57, showCoverageOnHover: false, spiderfyOnMaxZoom: false,
    zoomToBoundsOnClick: false, disableClusteringAtZoom: campusZoom, animate: false,
    iconCreateFunction(cluster) {
      return circle(cluster.getAllChildMarkers().map((marker) => marker.options.campus), map.getZoom());
    },
  });
  const markers = groups.map((group) => L.marker([group.point.lat, group.point.lon], {
    campus: group, icon: circle([group], 7),
  }).on('click', () => onCampus(group, { campusView: 'units' })));
  clusters.addLayers(markers);
  clusters.on('clusterclick', ({ layer }) => {
    const zoom = Math.min(campusZoom, Math.max(map.getZoom() + 1, map.getBoundsZoom(layer.getBounds(), false, [64, 64])));
    map.setView(layer.getLatLng(), zoom);
  });
  return {
    setCommentedPeople(people) {
      campusComments = commentPoints(groups, people, false);
      detailedComments = commentPoints(groups, people, true);
      updateComments(map.getZoom());
      return campusComments.length > 0;
    },
    update(zoom, enabled) {
      active = enabled;
      const showDensity = enabled && zoom < unitZoom;
      const showCircles = enabled && zoom < campusZoom;
      stage.classList.toggle('has-signature-density', showDensity);
      if (showCircles) {
        const zoomChanged = iconZoom !== zoom;
        if (zoomChanged) {
          for (const marker of markers) marker.setIcon(circle([marker.options.campus], zoom));
          iconZoom = zoom;
        }
        if (!map.hasLayer(clusters)) clusters.addTo(map);
        if (zoomChanged) clusters.refreshClusters(markers);
      } else if (map.hasLayer(clusters)) clusters.remove();
      draw(showDensity, zoom, locations);
      updateComments(zoom);
      return showCircles;
    },
  };
}
