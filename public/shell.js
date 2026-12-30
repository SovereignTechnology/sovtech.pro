// The home page's motion. Loaded in <head>: the first lines run before anything is painted, the rest
// once the page is parsed. No library, nothing from another site, nothing stored or sent.
//
// The page works without this file: it is then an ordinary page that scrolls. This turns it into one
// window. Screen 0 is the film; screens 1 to 4 sit in depth behind it, and one step (wheel, swipe,
// key, link) flies the camera to the next. /shell.css draws every state.
(() => {
  "use strict";
  const root = document.documentElement;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  root.classList.add("js");
  root.dataset.at = "0";

  const REEL = 8000; // how long a statement stays when its film can't play
  const set = (el, name, value) => el.style.setProperty(name, value);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // The drawings get the same "random" numbers on every visit, so they never look broken by chance.
  const dice = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  document.addEventListener("DOMContentLoaded", () => {
    const $ = (q, el = document) => el.querySelector(q);
    const $$ = (q, el = document) => [...el.querySelectorAll(q)];
    const film = $(".film"), reels = $$(".reel"), screens = $$(".screen"), menu = $(".menu");
    const names = ["", ...screens.map((s) => s.id)];
    let at = 0, busy = 0, landing = 0;
    // The film opens somewhere else on every visit: security is one of five things here, not all of them.
    for (let i = reels.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [reels[i], reels[j]] = [reels[j], reels[i]];
    }

    // The old home page's sections live on the work page now; old links keep working.
    const old = location.hash.slice(1);
    if (old && !names.includes(old) && film.dataset.old.split(" ").includes(old)) {
      location.replace(film.dataset.work + "#" + old);
      return;
    }

    /* ---- the camera ---- */
    screens.forEach((s, i) => {
      set(s, "--n", i);
      s.tabIndex = -1;
      $$(".rise", s).forEach((el, o) => set(el, "--o", o));
      $$(".steps li, .cell", s).forEach((el, o) => set(el, "--o", o));
    });
    const space = $(".space");

    function go(to, { focus = false, push = false } = {}) {
      to = clamp(to, 0, screens.length);
      if (to === at && root.dataset.ready) return;
      const from = at;
      at = to;
      busy = root.dataset.ready ? performance.now() + (still ? 150 : 1000) : 0; // the first picture isn't a step: the first push counts at once
      root.dataset.at = at;
      root.classList.add("flying");
      clearTimeout(landing);
      landing = setTimeout(() => root.classList.remove("flying"), 1000);
      set(space, "--cam", at === 0 ? -0.55 : at - 1);
      film.inert = at !== 0;
      screens.forEach((s, i) => {
        const on = i + 1 === at;
        s.classList.toggle("on", on);
        s.inert = !on;
        // A screen is entered at the end you come from.
        if (on) $(".in", s).scrollTop = from > at && !push ? 1e6 : 0;
      });
      $$(".rail a").forEach((a, i) => (i === at ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
      const url = at === 0 ? location.pathname + location.search : "#" + names[at];
      if (root.dataset.ready) history[push ? "pushState" : "replaceState"](null, "", url);
      if (focus && at > 0) screens[at - 1].focus({ preventScroll: true });
      at === 0 ? play() : pause();
      if (at === 1) plate.start();
    }
    const fromHash = () => Math.max(0, names.indexOf(location.hash.slice(1)));
    addEventListener("popstate", () => { shut(); go(fromHash()); });
    addEventListener("hashchange", () => { shut(); go(fromHash()); });

    document.addEventListener("click", (e) => {
      const a = e.target.closest("a[href]");
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      const href = a.getAttribute("href");
      const to = href === location.pathname ? 0 : href.startsWith("#") ? names.indexOf(href.slice(1)) : -1;
      if (to < 0) return;
      e.preventDefault();
      shut();
      go(to, { push: true, focus: e.detail === 0 });
    });

    /* ---- wheel, swipe, keys ---- */
    const inner = () => (at ? $(".in", screens[at - 1]) : null);
    const room = (dir) => {
      const el = inner();
      return !!el && (dir > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 2 : el.scrollTop > 2);
    };
    let sum = 0, lastWheel = 0, lastSize = 0, scrolled = 0;
    addEventListener("wheel", (e) => {
      if (e.ctrlKey || root.dataset.menu !== undefined) return;
      e.preventDefault();
      // The time the wheel moved, not the time we got to it: on a slow machine late events must not count as new pushes.
      const now = e.timeStamp, dy = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? innerHeight : 1);
      if (!dy) return;
      const gap = now - lastWheel, coasting = gap < 150 && Math.abs(dy) <= lastSize;
      lastWheel = now;
      lastSize = Math.abs(dy);
      if (now < busy) { sum = 0; return; }
      const dir = Math.sign(dy);
      if (room(dir)) { inner().scrollTop += dy; scrolled = now; sum = 0; return; }
      // The end of a long screen holds for a moment, and a trackpad still coasting doesn't count as a new push.
      if (now - scrolled < 260 || (coasting && now < busy + 500)) { if (coasting) scrolled = Math.max(scrolled, now - 200); return; }
      sum = Math.sign(sum) === dir ? sum + dy : dy;
      if (Math.abs(sum) >= 40) { sum = 0; go(at + dir); }
    }, { passive: false });

    let touch = null;
    addEventListener("touchstart", (e) => {
      const t = e.touches[0];
      touch = e.touches.length > 1 || root.dataset.menu !== undefined ? null : { x: t.clientX, y: t.clientY, up: room(-1), down: room(1) };
    }, { passive: true });
    addEventListener("touchend", (e) => {
      if (!touch) return;
      const t = e.changedTouches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y, was = touch;
      touch = null;
      if (e.timeStamp < busy) return;
      if (at === 0 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) return show(reel - Math.sign(dx));
      if (Math.abs(dy) < 45 || Math.abs(dx) > Math.abs(dy)) return;
      if (dy < 0 && !was.down) go(at + 1);
      if (dy > 0 && !was.up) go(at - 1);
    }, { passive: true });

    addEventListener("keydown", (e) => {
      if (e.key === "Escape" && root.dataset.menu !== undefined) return shut(true);
      if (e.altKey || e.ctrlKey || e.metaKey || root.dataset.menu !== undefined || e.target.closest("input, select, textarea")) return;
      const dir = { ArrowDown: 1, PageDown: 1, " ": e.shiftKey ? -1 : 1, ArrowUp: -1, PageUp: -1 }[e.key];
      if (e.key === " " && e.target.closest("button, a, summary")) return;
      if (dir) {
        e.preventDefault();
        if (room(dir)) inner().scrollBy({ top: dir * (e.key.startsWith("Arrow") ? 90 : innerHeight * 0.8), behavior: still ? "auto" : "smooth" });
        else if (e.timeStamp > busy) go(at + dir, { focus: true });
      } else if (at === 0 && (e.key === "ArrowRight" || e.key === "ArrowLeft")) show(reel + (e.key === "ArrowRight" ? 1 : -1));
      else if (e.key === "Home") go(0, { focus: true });
      else if (e.key === "End") go(screens.length, { focus: true });
    });

    /* ---- the film: five statements, each with its own reel ---- */
    let reel = 0, held = still || !!navigator.connection?.saveData, began = 0, spent = 0, leaving = 0;
    reels.forEach((r) => {
      let i = 0;
      const split = (node) => {
        for (const child of [...node.childNodes]) {
          if (child.nodeType !== 3) { split(child); continue; }
          const bits = document.createDocumentFragment();
          for (const part of child.data.split(/(\s+)/)) {
            if (!part.trim()) { if (part) bits.append(" "); continue; }
            const w = document.createElement("span"), word = document.createElement("span");
            w.className = "w";
            word.dataset.t = word.textContent = part;
            set(word, "--i", i++);
            w.append(word);
            bits.append(w);
          }
          child.replaceWith(bits);
        }
      };
      if (!still) split($(".statement", r));
    });
    const lines = $(".lines"), hold = $(".hold", lines);
    const bars = reels.map((r, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-label", lines.dataset.show.replace("%", i + 1));
      b.addEventListener("click", () => show(i));
      lines.append(b);
      return b;
    });
    const video = () => $("video", reels[reel]);

    function show(n) {
      n = (n + reels.length) % reels.length;
      if (n === reel) return;
      const was = reels[reel];
      clearTimeout(leaving);
      reels.forEach((r) => r.classList.remove("out", "first"));
      was.classList.remove("on");
      was.classList.add("out");
      leaving = setTimeout(() => { was.classList.remove("out"); $("video", was).pause(); }, 1100);
      set(bars[reel], "--p", 0);
      reel = n;
      reels[reel].classList.add("on");
      mark();
      const v = video();
      v.preload = "auto";
      try { v.currentTime = 0; } catch { /* not loaded yet: it starts at 0 anyway */ }
      const next = $("video", reels[(reel + 1) % reels.length]);
      if (!held) next.preload = "auto";
      spent = 0;
      play();
    }
    function mark() {
      bars.forEach((b, i) => (i === reel ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
      reels.forEach((r, i) => (r.inert = i !== reel));
    }
    function play() {
      began = performance.now();
      if (held || at !== 0 || document.hidden) return;
      video().play()?.catch(() => { /* low power mode: the still picture stays and the clock below moves on */ });
    }
    function pause() {
      reels.forEach((r) => $("video", r).pause());
    }
    reels.forEach((r, i) => $("video", r).addEventListener("ended", () => { if (i === reel && at === 0 && !held) show(reel + 1); }));
    hold.addEventListener("click", () => {
      held = !held;
      label();
      held ? pause() : play();
    });
    const label = () => {
      hold.setAttribute("aria-pressed", String(held));
      hold.setAttribute("aria-label", held ? hold.dataset.play : hold.dataset.pause);
    };
    document.addEventListener("visibilitychange", () => (document.hidden ? pause() : play()));

    /* ---- the menu ---- */
    const open = $(".menu-open"), close = $(".shut", menu), page = [$(".masthead"), $("main"), $(".rail")];
    $$("nav a", menu).forEach((a, o) => set(a, "--o", o));
    open.hidden = false;
    menu.inert = true;
    open.addEventListener("click", () => {
      root.dataset.menu = "";
      menu.inert = false;
      page.forEach((el) => (el.inert = true));
      open.setAttribute("aria-expanded", "true");
      pause();
      close.focus();
    });
    function shut(back) {
      if (root.dataset.menu === undefined) return;
      delete root.dataset.menu;
      menu.inert = true;
      page.forEach((el) => (el.inert = false));
      open.setAttribute("aria-expanded", "false");
      if (back === true) open.focus();
      play();
    }
    close.addEventListener("click", () => shut(true));

    /* ---- dust in the air, at every depth ---- */
    const rnd = dice(1969), motes = $(".motes"), tints = ["#8ce6cd", "#8ce6cd", "#f0a04b", "#f4efe3"];
    for (let i = 0; i < (innerWidth < 640 ? 24 : 60); i++) {
      const m = document.createElement("i"), size = 3 + rnd() ** 3 * 46;
      set(m, "--l", rnd() * 130 - 15 + "%");
      set(m, "--t", rnd() * 130 - 15 + "%");
      set(m, "--s", size + "px");
      set(m, "--z", Math.round(700 - rnd() * 6200) + "px");
      set(m, "--c", tints[Math.floor(rnd() * tints.length)]);
      set(m, "--a", (size > 20 ? 0.1 + rnd() * 0.16 : 0.3 + rnd() * 0.5).toFixed(2));
      motes.append(m);
    }

    /* ---- doorways drawn in thin lines, two to a room: the camera flies through them. Four thin strips each, not one
       big frame, which would cost a phone a full screen of memory apiece. ---- */
    for (let room = 0; room < screens.length; room++) {
      for (let i = 0; i < 2; i++) {
        for (const side of ["left", "right", "top", "bottom"]) {
          const line = document.createElement("b");
          line.className = side;
          set(line, "--z", -room * 1500 - 400 - i * 420 + "px");
          motes.append(line);
        }
      }
    }

    /* ---- one clock: the film's line, and the camera leaning toward the pointer ---- */
    const tilt = $(".tilt"), lean = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 };
    const leans = !still && matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (leans) addEventListener("pointermove", (e) => { lean.tx = e.clientX / innerWidth - 0.5; lean.ty = e.clientY / innerHeight - 0.5; }, { passive: true });
    let then = performance.now();
    (function tick(now) {
      const dt = clamp((now - then) / 1000, 0, 0.05);
      then = now;
      if (at === 0 && !document.hidden && root.dataset.menu === undefined) {
        const v = video(), moving = !v.paused && v.readyState > 1 && v.duration;
        if (!held && !moving) spent += dt * 1000;
        set(bars[reel], "--p", (moving || (held && v.currentTime) ? v.currentTime / v.duration : clamp(spent / REEL, 0, 1)).toFixed(4));
        if (!held && !moving && spent > REEL && now - began > REEL) show(reel + 1);
      } else if (leans && at > 0) {
        for (const [k, target] of [["x", lean.tx], ["y", lean.ty]]) {
          lean["v" + k] += ((target - lean[k]) * 26 - lean["v" + k] * 10.2) * dt;
          lean[k] += lean["v" + k] * dt;
        }
        set(tilt, "--ry", (lean.x * 3.2).toFixed(3) + "deg");
        set(tilt, "--rx", (-lean.y * 2.2).toFixed(3) + "deg");
      }
      requestAnimationFrame(tick);
    })(then);

    /* ---- the wall: one group at a time, and a light under the pointer ---- */
    const wall = $(".wall"), groups = $$(".legend button");
    groups.forEach((b) => b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      groups.forEach((g) => g.setAttribute("aria-pressed", String(g === b && on)));
      on ? (wall.dataset.only = b.dataset.group) : delete wall.dataset.only;
    }));
    wall.addEventListener("pointermove", (e) => {
      const r = wall.getBoundingClientRect();
      set(wall, "--mx", ((e.clientX - r.left) / r.width) * 100 + "%");
      set(wall, "--my", ((e.clientY - r.top) / r.height) * 100 + "%");
    }, { passive: true });

    /* ---- the drawing on the first screen: a pass of light finds three holes, a second one closes them ---- */
    const plate = (() => {
      const cv = $(".plate canvas"), c = cv.getContext("2d"), say = JSON.parse(cv.dataset.words);
      const SCAN = 3.4, FIX = 2.6, WAIT = 0.9, END = SCAN + WAIT + FIX + 0.6;
      const pick = dice(4242), nodes = [], links = [];
      say.lanes.forEach((_, lane) => {
        let before = null;
        for (let i = 0; i < 9; i++) {
          const n = { lane, u: 0.17 + (i / 8) * 0.8, v: (pick() - 0.5) * 0.5, r: 2.4 + pick() * 2.2, hole: say.holes[lane].at === i };
          if (before) links.push([before, n]);
          if (i > 2 && pick() > 0.55) links.push([nodes[nodes.length - 2], n]);
          nodes.push((before = n));
        }
      });
      for (let i = 0; i < 7; i++) links.push([nodes[Math.floor(pick() * 9)], nodes[9 + Math.floor(pick() * 9)]], [nodes[9 + Math.floor(pick() * 9)], nodes[18 + Math.floor(pick() * 9)]]);
      let t0 = null, w = 0, h = 0;
      function size() {
        const dpr = Math.min(2, devicePixelRatio || 1);
        w = cv.clientWidth;
        h = cv.clientHeight;
        cv.width = w * dpr;
        cv.height = h * dpr;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      const X = (n) => n.u * w, Y = (n) => (n.lane + 0.56 + n.v) * (h / 3);
      const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
      function draw(t) {
        c.clearRect(0, 0, w, h);
        const scan = 0.1 + ease(t / SCAN) * 0.95, fix = t < SCAN + WAIT ? 0 : 0.1 + ease((t - SCAN - WAIT) / FIX) * 0.95;
        c.lineWidth = 1;
        for (const [a, b] of links) {
          const seen = scan > Math.max(a.u, b.u);
          c.strokeStyle = seen ? "rgb(120 214 190 / .34)" : "rgb(130 165 185 / .13)";
          c.beginPath();
          c.moveTo(X(a), Y(a));
          const mid = (X(a) + X(b)) / 2;
          c.bezierCurveTo(mid, Y(a), mid, Y(b), X(b), Y(b));
          c.stroke();
        }
        const small = w < 420, notes = [];
        for (const n of nodes) {
          const x = X(n), y = Y(n), age = clamp((scan - n.u) * 14, 0, 1), shut = n.hole ? clamp((fix - n.u) * 12, 0, 1) : 1;
          const colour = n.hole && shut < 1 ? "240 160 75" : "140 230 205";
          if (age > 0) {
            const g = c.createRadialGradient(x, y, 0, x, y, n.hole ? 30 : 13);
            g.addColorStop(0, `rgb(${colour} / ${n.hole ? 0.55 * age : 0.3 * age})`);
            g.addColorStop(1, `rgb(${colour} / 0)`);
            c.fillStyle = g;
            c.fillRect(x - 30, y - 30, 60, 60);
          }
          c.fillStyle = age > 0 ? `rgb(${colour})` : "rgb(130 165 185 / .4)";
          c.beginPath();
          c.arc(x, y, n.hole ? 5 : n.r, 0, 7);
          c.fill();
          if (n.hole && age > 0) {
            c.strokeStyle = `rgb(${colour} / ${0.8 * age})`;
            c.beginPath();
            c.arc(x, y, 10 + (1 - age) * 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * (shut < 1 ? 1.62 + 0.38 * shut : 2));
            c.stroke();
            notes.push([shut > 0.5 ? say.fixed : say.holes[n.lane].name, x, y - 20, `rgb(${colour} / ${age})`]);
          }
        }
        c.font = `${small ? 11 : 12.5}px "Space Mono", monospace`;
        c.textAlign = "center";
        c.lineWidth = 6;
        c.lineJoin = "round";
        c.strokeStyle = "#081624";
        for (const [words, x, y, colour] of notes) {
          c.strokeText(words, x, y);
          c.fillStyle = colour;
          c.fillText(words, x, y);
        }
        c.textAlign = "left";
        c.lineWidth = 1;
        c.fillStyle = "rgb(168 188 200)";
        say.lanes.forEach((name, i) => c.fillText(name, 0, (i + 0.56) * (h / 3) + 4));
        for (const [u, on, tint] of [[scan, t < SCAN + 0.2, "140 230 205"], [fix, fix > 0 && t < END, "244 239 227"]]) {
          if (!on || u > 1.02) continue;
          const g = c.createLinearGradient(u * w - 70, 0, u * w, 0);
          g.addColorStop(0, `rgb(${tint} / 0)`);
          g.addColorStop(1, `rgb(${tint} / .16)`);
          c.fillStyle = g;
          c.fillRect(u * w - 70, 0, 70, h);
          c.fillStyle = `rgb(${tint} / .8)`;
          c.fillRect(u * w, 0, 1, h);
        }
      }
      const step = (now) => {
        const t = (now - t0) / 1000;
        draw(t);
        if (t < END) requestAnimationFrame(step);
      };
      size();
      draw(0);
      new ResizeObserver(() => { size(); draw(t0 === null ? 0 : still ? END : Math.min(END, (performance.now() - t0) / 1000)); }).observe(cv);
      return { start() {
        if (t0 !== null) return;
        t0 = performance.now() + (still ? -END * 1000 : 900);
        requestAnimationFrame(still ? () => draw(END) : function first(now) { now < t0 ? requestAnimationFrame(first) : step(now); });
      } };
    })();

    /* ---- first picture ---- */
    label();
    mark();
    reels[0].classList.add("on", "first");
    if (!held) video().preload = "auto";
    go(fromHash());
    root.dataset.ready = "yes";
    play();
  });
})();
