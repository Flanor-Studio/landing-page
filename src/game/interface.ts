import type { drawMap } from './map';
import type { Point } from './layout';
import { spawn, stations, type Station } from './stations';

interface Actions {
  reset(): void;
  travel(station: Station): void;
  visit(): void;
  pauseInput(): void;
}

const digits = new Intl.NumberFormat('fa-IR', { useGrouping: false });
type Panel = 'map' | 'guide' | 'catalog' | 'project';

export function element<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error('Missing island element ' + selector);
  return node;
}

export function createInterface(stage: HTMLElement, actions: Actions) {
  const speed = element<HTMLOutputElement>(stage, '[data-speed]');
  const count = element<HTMLOutputElement>(stage, '[data-count]');
  const driveHud = element<HTMLElement>(stage, '.drive-hud');
  const nearby = element<HTMLElement>(stage, '[data-nearby]');
  const nearbyLabel = element<HTMLElement>(nearby, '[data-nearby-label]');
  const announcement = element<HTMLElement>(stage, '[data-announcement]');
  const header = element<HTMLElement>(stage, '[data-game-header]');
  const mapCanvas = element<HTMLCanvasElement>(stage, '[data-mini-map]');
  const atlasCanvas = element<HTMLCanvasElement>(document, '[data-atlas]');
  const atlas = element<HTMLElement>(document, '.atlas');
  const mapKey = element<HTMLElement>(document, '[data-map-key]');
  const atlasPins = Array.from(atlas.querySelectorAll<HTMLButtonElement>('[data-travel]'));
  const panels = {
    map: element<HTMLDialogElement>(document, '[data-panel="map"]'),
    guide: element<HTMLDialogElement>(document, '[data-panel="guide"]'),
    catalog: element<HTMLDialogElement>(document, '[data-panel="catalog"]'),
    project: element<HTMLDialogElement>(document, '[data-panel="project"]'),
  };
  const labels = Array.from(stage.querySelectorAll<HTMLButtonElement>('[data-station]'));
  const status = new Set<string>();
  let active: HTMLDialogElement | undefined;
  let position: Point & { heading: number } = spawn;
  let mapRenderer: typeof drawMap | undefined;
  let mapContext: CanvasRenderingContext2D | null = null;
  let atlasContext: CanvasRenderingContext2D | null = null;
  let lastStation: Station | undefined;

  function open(which: Panel) {
    if (active === panels[which] && active.open) return;
    active?.close();
    active = panels[which];
    active.showModal();
    actions.pauseInput();
    if (which === 'map' && atlasContext) mapRenderer?.(atlasContext, position, status, true);
  }

  function openStation(station: Station) {
    const { destination } = station;
    const panel = panels.project;
    panel.setAttribute('aria-label', destination.name);
    for (const card of panel.querySelectorAll<HTMLElement>('[data-project-card]')) {
      card.hidden = card.dataset.projectCard !== destination.id;
      if (card.hidden) card.querySelector('video')?.pause();
    }
    open('project');
  }

  for (const dialog of Object.values(panels)) {
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      dialog.querySelector('video')?.pause();
      if (active === dialog) active = undefined;
    });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const { left, top, right, bottom } = dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
    });
  }

  for (const trigger of document.querySelectorAll<HTMLElement>('[data-open]')) {
    trigger.addEventListener('click', event => {
      if (event instanceof MouseEvent && (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)) return;
      event.preventDefault();
      open(trigger.dataset.open as Panel);
    });
  }

  for (const trigger of document.querySelectorAll<HTMLElement>('[data-station]')) {
    trigger.addEventListener('click', () => openStation(stations[Number(trigger.dataset.station)]));
  }

  for (const trigger of panels.map.querySelectorAll<HTMLButtonElement>('[data-travel]')) {
    trigger.addEventListener('click', () => actions.travel(stations[Number(trigger.dataset.travel)]));
  }

  element(stage, '[data-home]').addEventListener('click', event => {
    event.preventDefault();
    actions.reset();
  });
  element(stage, '[data-reset]').addEventListener('click', actions.reset);
  element(stage, '[data-visit]').addEventListener('click', actions.visit);

  const fullscreen = element<HTMLButtonElement>(panels.guide, '[data-fullscreen]');
  if (document.fullscreenEnabled) {
    fullscreen.hidden = false;
    fullscreen.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        fullscreen.textContent = 'تمام‌صفحه در دسترس نیست';
      }
    });
    document.addEventListener('fullscreenchange', () => {
      fullscreen.textContent = document.fullscreenElement ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه';
    });
  }

  function ready() {
    for (const selector of ['[data-game-header]', '[data-stations]', '[data-game-ui]', '[data-touch]']) {
      element<HTMLElement>(stage, selector).hidden = false;
    }
    stage.dataset.world = 'ready';
  }

  function setStation(station: Station | undefined) {
    if (lastStation === station) return;
    lastStation = station;
    nearby.hidden = !station;
    labels.forEach((label, index) => label.toggleAttribute('data-near', stations[index] === station));
    if (!station) return;
    nearbyLabel.textContent = 'بازدید از ' + station.destination.name;
    if (!status.has(station.destination.id)) {
      status.add(station.destination.id);
      atlasPins[stations.indexOf(station)]?.setAttribute('data-visited', '');
      count.value = digits.format(status.size) + ' / ' + digits.format(stations.length);
      announcement.textContent = 'به ایستگاه ' + station.destination.name + ' رسیدی.';
    }
  }

  function setSpeed(value: number) {
    const kilometers = Math.min(99, Math.round(Math.abs(value) * 3.6));
    const formatted = String(kilometers).padStart(2, '0');
    if (speed.value === formatted) return;
    speed.value = formatted;
    driveHud.style.setProperty('--speed', (kilometers / 90).toFixed(3));
  }

  function setMapRenderer(renderer: typeof drawMap) {
    if (mapRenderer) return;
    mapRenderer = renderer;
    mapContext = mapCanvas.getContext('2d');
    atlasContext = atlasCanvas.getContext('2d');
    atlas.hidden = !atlasContext;
    mapKey.hidden = !atlasContext;
    if (active === panels.map && atlasContext) mapRenderer(atlasContext, position, status, true);
  }

  function updateMap(pose: Point & { heading: number }) {
    position = pose;
    if (mapContext && mapCanvas.clientWidth) mapRenderer?.(mapContext, position, status);
  }

  function updateLabels(project: (x: number, y: number, z: number) => Point2) {
    const { clientWidth, clientHeight } = stage;
    const top = header.offsetTop + header.offsetHeight + 12;
    labels.forEach((label, index) => {
      const station = stations[index];
      const { x, y } = project(station.buildingX, station.labelY, station.buildingZ);
      const visible = x > 75 && x < clientWidth - 75 && y > top && y < clientHeight - 135;
      label.toggleAttribute('data-offscreen', !visible);
      if (!label.offsetWidth) return;
      if (visible) {
        const baseline = Math.max(y, top + label.offsetHeight);
        label.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(baseline)}px,0) translate(-50%,-100%)`;
        return;
      }

      const halfWidth = label.offsetWidth / 2;
      const halfHeight = label.offsetHeight / 2;
      const edgeX = Math.max(halfWidth + 8, Math.min(clientWidth - halfWidth - 8, x));
      const edgeY = Math.max(top + halfHeight, Math.min(clientHeight - 135 - halfHeight, y));
      const angle = Math.atan2(y - edgeY, x - edgeX);
      label.style.setProperty('--arrow-angle', `${angle}rad`);
      label.style.transform = `translate3d(${Math.round(edgeX)}px, ${Math.round(edgeY)}px,0) translate(-50%,-50%)`;
    });
  }

  return {
    open,
    openStation,
    ready,
    setStation,
    setSpeed,
    setMapRenderer,
    updateMap,
    updateLabels,
    get panel() { return active?.open ? active.dataset.panel as Panel : undefined; },
    closePanel() { active?.close(); },
  };
}

interface Point2 { x: number; y: number }
