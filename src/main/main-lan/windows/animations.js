import { screen } from "electron";

const activeAnimations = new WeakMap();
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

function runWindowAnimation(win, getTargetCoords, duration) {
  if (!win || win.isDestroyed()) return;

  const existing = activeAnimations.get(win);
  if (existing) clearInterval(existing);

  const startBounds = win.getBounds();
  const display = screen.getDisplayMatching(startBounds);
  const { targetX, targetY } = getTargetCoords(display.workArea, startBounds);
  const startTime = performance.now();

  const interval = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(interval);
      activeAnimations.delete(win);
      return;
    }

    const elapsed = performance.now() - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased = easeOutCubic(progress);

    win.setBounds({
      x: Math.round(startBounds.x + (targetX - startBounds.x) * eased),
      y: Math.round(startBounds.y + (targetY - startBounds.y) * eased),
      width: startBounds.width,
      height: startBounds.height,
    });

    if (progress >= 1) {
      clearInterval(interval);
      activeAnimations.delete(win);
    }
  }, 1000 / 60);

  activeAnimations.set(win, interval);
}

export function animateWindowToCenter(win, duration = Math.floor(Math.random() * 200) + 300) {
  runWindowAnimation(
    win,
    ({ x: areaX, y: areaY, width: areaW, height: areaH }, bounds) => ({
      targetX: Math.floor(Math.random() * 20) - 10 + Math.round(areaX + (areaW - bounds.width) / 2),
      targetY: Math.floor(Math.random() * 20) - 10 + Math.round(areaY + (areaH - bounds.height) / 2),
    }),
    duration,
  );
}

export function animateWindowScatter(win, duration = Math.floor(Math.random() * 200) + 300) {
  runWindowAnimation(
    win,
    ({ x: areaX, y: areaY, width: areaW, height: areaH }, bounds) => {
      const maxX = Math.max(0, areaW - bounds.width);
      const maxY = Math.max(0, areaH - bounds.height);
      return {
        targetX: areaX + Math.floor(Math.random() * (maxX + 1)),
        targetY: areaY + Math.floor(Math.random() * (maxY + 1)),
      };
    },
    duration,
  );
}
