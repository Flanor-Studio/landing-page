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
      const video = card.querySelector<HTMLVideoElement>('video');
      if (card.hidden) video?.pause();
      else if (video?.dataset.poster && !video.poster) video.poster = video.dataset.poster;
    }
    open('project');
  }

  for (const dialog of Object.values(panels)) {
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      for (const video of dialog.querySelectorAll('video')) video.pause();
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
    const used: { x:number; y:number; width:number; height:number }[] = [];
    labels.forEach((label, index) => {
      const station = stations[index];
      const { x, y } = project(station.buildingX, station.labelY, station.buildingZ);
      const visible = x > 75 && x < clientWidth - 75 && y > top+44 && y < clientHeight - 145;
      label.toggleAttribute('data-offscreen', !visible);
      const width = label.offsetWidth, height = label.offsetHeight;
      if (!width) return;
      const left = width/2 + 8, right = clientWidth-left;
      const low = top + height/2, high = Math.max(low, clientHeight - 145 - height/2);
      let cx = Math.max(left, Math.min(right, x));
      let cy = Math.max(low, Math.min(high, y - height/2));
      const fits = (a:number,b:number) => used.every(r =>
        Math.abs(a-r.x) >= (r.width+width)/2+6 || Math.abs(b-r.y) >= (r.height+height)/2+6);
      if (!fits(cx,cy)) {
        const slots = [];
        for (let a=left; a<=right; a+=width+8) {
          for (let b=low; b<=high; b+=height+8) {
            if (fits(a,b)) slots.push({a,b,d:Math.hypot(cx-a,cy-b)});
          }
        }
        const best = slots.sort((a,b)=>a.d-b.d)[0];
        if (!best) {
          label.style.visibility = 'hidden';
          return;
        }
        cx = best.a;
        cy = best.b;
      }
      label.style.visibility = '';
      used.push({x:cx,y:cy,width,height});
      label.style.setProperty('--arrow-angle', `${Math.atan2(y-cy,x-cx)}rad`);
      label.style.transform = `translate3d(${Math.round(cx)}px, ${Math.round(cy)}px,0) translate(-50%,-50%)`;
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
