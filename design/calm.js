{
  const x = document.getElementById('xray');
  const r = x.querySelector('input[type=range]');
  const set = v => x.style.setProperty('--cut', v + '%');
  r.addEventListener('input', () => set(r.value));
  // one gentle hint on load: the divider sweeps once, then rests (skipped under reduced motion)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let t0 = null;
    const path = [52, 18, 84, 52];
    const step = ts => {
      if (t0 === null) t0 = ts;
      const p = Math.min((ts - t0) / 2600, 1), seg = Math.min(Math.floor(p * 3), 2), f = p * 3 - seg;
      const e = f < .5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
      const v = path[seg] + (path[seg + 1] - path[seg]) * e;
      set(v); r.value = v;
      if (p < 1) requestAnimationFrame(step);
    };
    setTimeout(() => requestAnimationFrame(step), 700);
  }
}
