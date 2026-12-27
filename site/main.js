// The static page keeps the main example, results and install commands available offline.
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const root = document.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const canAnimate = (event) => !reduced.matches && (!event || event.detail !== 0);
  const announce = (text) => { $("#announcement").textContent = text; };

  // Each element has at most one programmatic animation. Reversals start at the painted position.
  const animations = new WeakMap();
  function animate(element, frames, duration = 220, done) {
    animations.get(element)?.cancel();
    if (reduced.matches || !element.animate) { done?.(); return; }
    const animation = element.animate(frames, { duration, easing: "cubic-bezier(.23,1,.32,1)" });
    animations.set(element, animation);
    animation.onfinish = () => {
      if (animations.get(element) !== animation) return;
      animations.delete(element);
      done?.();
    };
  }
  function slide(element, direction) {
    animate(element, [
      { opacity: .35, transform: "translateX(" + direction * 24 + "px)" },
      { opacity: 1, transform: "translateX(0)" },
    ]);
  }
  let toastTimer;
  function notify(message) {
    const toast = $(".toast");
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("visible");
    toastTimer = setTimeout(() => {
      toast.classList.remove("visible");
      toast.textContent = "";
    }, 2400);
  }

  // Persist only explicit choices, even if third-party storage is disabled.
  function preference(key, value) {
    try {
      const name = "verifa11y." + key;
      if (value === undefined) return localStorage.getItem(name);
      if (value === null) localStorage.removeItem(name);
      else localStorage.setItem(name, value);
    } catch { /* Continue with in-memory choices. */ }
  }
  const theme = $(".theme");
  let themeTimer;
  function setTheme(mode, transition = false) {
    if (transition) {
      root.classList.add("switching");
      clearTimeout(themeTimer);
      themeTimer = setTimeout(() => root.classList.remove("switching"), 320);
    }
    const dark = mode === "dark" || (!mode && systemDark.matches);
    root.dataset.theme = dark ? "dark" : "light";
    theme.title = dark ? "Switch to light theme" : "Switch to dark theme";
    theme.setAttribute("aria-label", theme.title);
  }
  theme.hidden = false;
  setTheme(preference("theme"));
  theme.addEventListener("click", (event) => {
    const mode = root.dataset.theme === "dark" ? "light" : "dark";
    setTheme(mode, canAnimate(event));
    preference("theme", mode);
    announce(mode === "light" ? "Light theme" : "Dark theme");
  });
  systemDark.addEventListener("change", () => {
    if (!preference("theme")) setTheme(null);
  });

  // Mobile navigation retains normal anchor and keyboard behavior.
  const nav = $("#navigation");
  const menu = $(".menu");
  const narrow = matchMedia("(max-width: 880px)");
  function toggleMenu(open, motion = false) {
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    nav.hidden = narrow.matches && !open;
    if (motion && open) animate(nav, [{ opacity: 0, transform: "translateY(-5px) scale(.98)" }, { opacity: 1, transform: "none" }], 165);
  }
  menu.hidden = false;
  toggleMenu(false);
  narrow.addEventListener("change", () => toggleMenu(false));
  menu.addEventListener("click", (event) => {
    toggleMenu(nav.hidden, canAnimate(event));
    if (event.detail === 0 && !nav.hidden) $("a", nav).focus();
  });
  nav.addEventListener("click", (event) => { if (event.target.closest("a")) toggleMenu(false); });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && narrow.matches && !nav.hidden) {
      toggleMenu(false);
      menu.focus();
    }
  });
  for (const name of ["pointerdown", "focusin"]) {
    document.addEventListener(name, (event) => {
      if (narrow.matches && !nav.hidden && !nav.contains(event.target) && !menu.contains(event.target)) toggleMenu(false);
    });
  }
  const links = $$("a", nav);
  const sections = links.map((link) => $(link.hash));
  const progress = $(".reading-progress");
  let pending = false;
  function updateScroll() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const extent = Math.max(1, root.scrollHeight - innerHeight);
      const ratio = Math.min(1, Math.max(0, scrollY / extent));
      progress.style.setProperty("--read", ratio);
      let current = 0;
      sections.forEach((section, index) => {
        if (section.getBoundingClientRect().top <= Math.min(180, innerHeight * .3)) current = index;
      });
      if (ratio > .995) current = links.length - 1;
      if ($("#install").getBoundingClientRect().top < 120 && current < links.length - 1) current = -1;
      links.forEach((link, index) => {
        if (index === current) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    });
  }
  addEventListener("scroll", updateScroll, { passive: true });
  new ResizeObserver(updateScroll).observe(document.body);
  updateScroll();

  // Loop one row of real links. Wrap each logo only after it has left the viewport.
  function setupMarquee() {
    const viewport = $(".marquee");
    const list = $(".mq-list");
    const logos = $$("a", list);
    const toggle = $(".mq-toggle");
    let edges = [], width = 0, offset = 0, frame, last;
    let visible = false, paused = false, hovered = false, drag;

    function move(value) {
      offset = ((value % width) + width) % width;
      list.style.translate = -offset + "px";
      logos.forEach((logo, i) => {
        const wrap = edges[i] <= offset;
        if (wrap !== Boolean(logo.style.translate)) logo.style.translate = wrap ? width + "px" : "";
      });
    }
    function tick(now) {
      if (last) move(offset + Math.min(now - last, 64) * width / 52000);
      last = now;
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame);
      last = 0;
      if (visible && !paused && !hovered && !drag && !reduced.matches && !list.contains(document.activeElement)) {
        frame = requestAnimationFrame(tick);
      }
    }
    function reveal(logo) {
      // Browsers can leave a partly visible link clipped when tabbing through a scroll container.
      const box = logo.getBoundingClientRect();
      const bounds = viewport.getBoundingClientRect();
      if (box.left >= bounds.left + 12 && box.right <= bounds.right - 12) return;
      const delta = box.left + box.width / 2 - bounds.left - bounds.width / 2;
      if (reduced.matches) viewport.scrollLeft += delta;
      else move(offset + delta);
    }
    function measure() {
      viewport.classList.toggle("rolling", !reduced.matches);
      toggle.hidden = reduced.matches;
      for (const logo of logos) logo.style.translate = "";
      list.style.translate = "";
      if (!reduced.matches) {
        width = list.getBoundingClientRect().width;
        edges = logos.map((logo) => logo.offsetLeft + logo.offsetWidth);
        move(offset);
      }
      if (list.contains(document.activeElement)) reveal(document.activeElement);
      sync();
    }
    const sizes = new ResizeObserver(measure);
    sizes.observe(list);
    sizes.observe(viewport);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(viewport);
    reduced.addEventListener("change", measure);
    measure();
    toggle.addEventListener("click", () => {
      paused = !paused;
      toggle.setAttribute("aria-label", paused ? "Resume scrolling logos" : "Pause scrolling logos");
      $("use", toggle).setAttribute("href", paused ? "#play" : "#pause");
      sync();
    });
    viewport.addEventListener("pointerenter", (e) => { hovered = e.pointerType === "mouse"; sync(); });
    viewport.addEventListener("pointerleave", () => { hovered = false; sync(); });
    list.addEventListener("focusin", (event) => {
      sync();
      // Leave a pressed link under the pointer.
      if (!event.target.matches(":active")) reveal(event.target);
    });
    list.addEventListener("focusout", () => queueMicrotask(sync));
    viewport.addEventListener("pointerdown", (e) => {
      if (reduced.matches || !e.isPrimary || e.pointerType === "mouse") return;
      drag = { start: e.clientX, offset };
      sync();
    });
    viewport.addEventListener("pointermove", (e) => {
      if (!drag || !e.isPrimary) return;
      const dx = drag.start - e.clientX;
      if (Math.abs(dx) < 6 && !viewport.hasPointerCapture(e.pointerId)) return;
      viewport.setPointerCapture(e.pointerId);
      move(drag.offset + dx);
    });
    for (const type of ["pointerup", "pointercancel"]) {
      viewport.addEventListener(type, () => { drag = null; sync(); });
    }
  }
  setupMarquee();

  function particles(anchor) {
    if (reduced.matches || !anchor.animate) return;
    const rect = anchor.getBoundingClientRect();
    for (let i = 0; i < 8; i++) {
      const dot = document.createElement("i");
      dot.className = "particle";
      dot.style.left = rect.left + rect.width / 2 - 2 + "px";
      dot.style.top = rect.top + rect.height / 2 - 2 + "px";
      const theta = i * Math.PI / 4;
      const distance = i % 2 ? 23 : 32;
      document.body.append(dot);
      const offset = (radius) => "translate(" + Math.cos(theta) * radius + "px," + Math.sin(theta) * radius + "px)";
      animate(dot, [{ transform: offset(6), opacity: 1 }, { transform: offset(distance) + " rotate(75deg)", opacity: 0 }], 390, () => dot.remove());
    }
  }
  for (const block of $$("[data-copy-block]")) {
    const code = $("pre", block);
    const button = document.createElement("button");
    button.className = "icon-btn copy";
    button.type = "button";
    const step = block.closest("li");
    const label = step ? $("p", step).textContent.split(". ")[0] : "npm i -g verifa11y";
    button.setAttribute("aria-label", "Copy code for " + label);
    button.title = "Copy to clipboard";
    button.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#copy"/></svg><svg class="icon" aria-hidden="true"><use href="#check"/></svg>';
    let reset;
    button.addEventListener("click", async (event) => {
      try {
        await navigator.clipboard.writeText(code.textContent.trim());
        button.classList.add("done");
        notify("Copied to clipboard");
        if (canAnimate(event)) particles(button);
        clearTimeout(reset);
        reset = setTimeout(() => button.classList.remove("done"), 1600);
      } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        notify("Clipboard unavailable. Copy the selected text manually.");
      }
    });
    block.append(button);
  }

  // Animate native disclosures. Keep the content present until a closing transition finishes.
  for (const details of $$("details")) {
    const summary = $("summary", details);
    let target = details.open;
    summary.addEventListener("click", (event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      target = !target;
      const start = details.getBoundingClientRect().height;
      animations.get(details)?.cancel();
      if (!canAnimate(event)) {
        details.open = target;
        details.style.overflow = "";
        return;
      }
      details.open = target;
      const end = details.getBoundingClientRect().height;
      details.open = true;
      details.style.overflow = "clip";
      animate(details, [{ height: start + "px" }, { height: end + "px" }], target ? 240 : 175, () => {
        details.open = target;
        details.style.overflow = "";
      });
    });
  }

  // Match the scan line to the actual position of each item in the illustrated page.
  function setupGarden() {
    const track = $(".scan-track");
    const pin = $(".scan-pin");
    const garden = $(".site", track);
    const marks = $$(".sp-el", garden);
    const findings = $$(".finding", track);
    const slider = $("#scan-progress");
    const play = $(".scan-play");
    const verifiedCount = $('[data-hud="ok"]', track);
    const rejectedCount = $('[data-hud="no"]', track);
    const duration = 6600;
    let stops, position = 1, pinned = false, inView = false;
    let control = "scroll", frame;
    $(".scan-controls").hidden = false;

    function draw(progress) {
      // Enter the end states when the slider rounds to 0% or 100% on fractional scroll positions.
      position = progress >= .995 ? 1 : progress < .005 ? 0 : progress;
      pin.style.setProperty("--position", position);
      pin.classList.toggle("scanning", position > 0 && position < 1);
      slider.value = Math.round(position * 100);
      let verified = 0, rejected = 0;
      marks.forEach((mark, i) => {
        const start = stops[i];
        const end = Math.min(start + .1, stops[i + 1] ?? 1);
        const phase = position < start ? "waiting" : position < (start + end) / 2 ? "found" : position < end ? "testing" : "";
        if (phase !== (mark.dataset.phase || "")) {
          for (const node of [mark, findings[i]]) {
            if (phase) node.dataset.phase = phase;
            else delete node.dataset.phase;
          }
        }
        if (!phase) mark.dataset.ok === "1" ? verified++ : rejected++;
      });
      if (verifiedCount.textContent !== String(verified)) verifiedCount.textContent = verified;
      if (rejectedCount.textContent !== String(rejected)) rejectedCount.textContent = rejected;
      slider.setAttribute("aria-valuetext", slider.value + "%, " + verified + " verified, " + rejected + " rejected");
      const action = control === "playing" ? "Pause" : position === 1 ? "Replay" : "Play";
      if ($("span", play).textContent !== action + " scan") {
        $("span", play).textContent = action + " scan";
        $("use", play).setAttribute("href", "#" + (action === "Replay" ? "redo" : action.toLowerCase()));
      }
    }
    function stopAt(value) {
      cancelAnimationFrame(frame);
      control = "manual";
      draw(value);
    }
    function start() {
      const from = position === 1 ? 0 : position;
      const startTime = performance.now() - from * duration;
      control = "playing";
      function advance(now) {
        const progress = (now - startTime) / duration;
        if (progress >= 1) {
          stopAt(1);
          announce(slider.getAttribute("aria-valuetext"));
        } else {
          draw(progress);
          frame = requestAnimationFrame(advance);
        }
      }
      frame = requestAnimationFrame(advance);
    }
    function followScroll() {
      if (!pinned || control !== "scroll") return;
      const rect = track.getBoundingClientRect();
      const lead = Math.min(innerHeight * .38, 320);
      const top = parseFloat(getComputedStyle(pin).top);
      const progress = (top + lead - rect.top) / (rect.height - pin.offsetHeight + lead);
      if ((progress <= 0 && position === 0) || (progress >= 1 && position === 1)) return;
      draw(progress);
    }
    function configure() {
      const rect = garden.getBoundingClientRect();
      stops = marks.map((mark) => {
        const box = mark.getBoundingClientRect();
        return (box.top + box.height / 2 - rect.top) / rect.height;
      });
      play.hidden = reduced.matches;
      const height = pin.offsetHeight;
      pin.style.setProperty("--frame-height", height + "px");
      pinned = !narrow.matches && !reduced.matches && height + 115 <= innerHeight;
      track.classList.toggle("pinned", pinned);
      if (reduced.matches) stopAt(1);
      else if (control !== "scroll") draw(position);
      else if (pinned) { draw(position); followScroll(); }
      else if (inView) start();
      else draw(0);
    }
    play.addEventListener("click", () => control === "playing" ? stopAt(position) : start());
    slider.addEventListener("input", () => stopAt(Number(slider.value) / 100));
    $(".scan-end").addEventListener("click", () => {
      stopAt(1);
      announce(slider.getAttribute("aria-valuetext"));
    });
    configure();
    new ResizeObserver(configure).observe(pin);
    addEventListener("resize", configure);
    reduced.addEventListener("change", () => { control = "scroll"; configure(); });
    addEventListener("scroll", followScroll, { passive: true });
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      if (inView && !pinned && control === "scroll" && !reduced.matches) start();
      if (!inView && control === "playing") stopAt(1);
      if (!inView && pinned) control = "scroll";
    }, { threshold: .35 }).observe(pin);
  }
  setupGarden();

  // Recorded verdicts. Replay changes presentation only and never submits a page.
  const deck = $(".deck");
  const examples = $$(".example", deck);
  const pager = $(".pager");
  const previous = $(".prev", pager);
  const next = $(".next", pager);
  const replay = $(".replay", $("#preview"));
  let active = 0;
  let replayTimer;
  let drag;
  pager.hidden = replay.hidden = false;
  function showChecks(example, count = 6) {
    const bars = $$(".segments i", example);
    bars.forEach((bar, i) => bar.classList.toggle("pending", i >= count));
    const passed = bars.filter((bar) => bar.classList.contains("ok")).length;
    $(".passed", example).textContent = count < bars.length ? "Checking " + (count + 1) + " of " + bars.length : passed + " of " + bars.length + " checks passed";
    example.classList.toggle("replaying", count < bars.length);
    $("h3", example).textContent = count === bars.length ? example.dataset.verdict : "Verifying patch…";
  }
  examples.forEach((example) => { example.dataset.verdict = $("h3", example).textContent; });
  function play(motion) {
    clearTimeout(replayTimer);
    const example = examples[active];
    let step = motion ? 0 : 6;
    const advance = () => {
      showChecks(example, step);
      if (step < 6 && !reduced.matches) {
        step++;
        replayTimer = setTimeout(advance, 170);
        return;
      }
      showChecks(example);
      announce(example.dataset.title + ". " + example.dataset.verdict + ". " + $(".passed", example).textContent);
      if (motion && example.classList.contains("ok")) particles($(".verdict-icon", example));
    };
    advance();
  }
  function select(index, motion = false) {
    if (!examples[index]) return;
    clearTimeout(replayTimer);
    const direction = Math.sign(index - active);
    const last = examples[active];
    animations.get(last)?.cancel();
    last.style.transform = "";
    showChecks(last);
    last.hidden = true;
    active = index;
    const example = examples[active];
    example.hidden = false;
    previous.setAttribute("aria-disabled", String(active === 0));
    next.setAttribute("aria-disabled", String(active === examples.length - 1));
    $(".example-name", pager).textContent = example.dataset.title;
    $(".page-num b", pager).textContent = active + 1;
    announce(example.getAttribute("aria-label") + ". " + example.dataset.verdict);
    if (motion && direction) slide(example, direction);
  }
  previous.addEventListener("click", (event) => select(active - 1, canAnimate(event)));
  next.addEventListener("click", (event) => select(active + 1, canAnimate(event)));
  replay.addEventListener("click", (event) => play(canAnimate(event)));
  $("#preview").addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const index = { ArrowRight: active + 1, ArrowLeft: active - 1, Home: 0, End: examples.length - 1 }[event.key];
    if (index === undefined) return;
    event.preventDefault();
    const restore = deck.contains(document.activeElement);
    select(index);
    if (restore) $("summary", examples[active]).focus({ preventScroll: true });
  });
  // The full replay shows every check next to the diff. Keep the hero's carousel independent.
  function setupScenarios() {
    const player = $(".scenario-player");
    const list = $(".scenario-list", player);
    const output = $(".scenario-content", player);
    let activeCase = 1, timer;
    const choices = examples.map((example, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = example.dataset.title;
      button.addEventListener("click", () => run(i));
      return button;
    });
    // Keep the original six examples together, followed by the new contrast codemod.
    list.append(...choices.slice(1), choices[0]);
    function run(index, motion = !reduced.matches, notify = true) {
      clearTimeout(timer);
      const direction = Math.sign(index - activeCase);
      activeCase = index;
      choices.forEach((choice, i) => choice.setAttribute("aria-pressed", String(i === index)));
      const sample = examples[index].cloneNode(true);
      sample.removeAttribute("id");
      sample.setAttribute("aria-label", sample.dataset.title);
      sample.style.transform = "";
      sample.hidden = false;
      const checks = $(".va-checks", sample);
      $(".proof", sample).replaceWith($(".source", sample));
      output.replaceChildren(sample, checks);
      if (motion && direction) slide(sample, direction);
      const title = $("h3", sample);
      let step = motion ? 0 : checks.children.length;
      function advance() {
        const done = step === checks.children.length;
        sample.classList.toggle("replaying", !done);
        title.textContent = done ? sample.dataset.verdict : "Checking " + (step + 1) + " of " + checks.children.length;
        Array.from(checks.children).forEach((item, i) => item.classList.toggle("pending", i >= step));
        if (!done) {
          step++;
          timer = setTimeout(advance, 175);
        } else if (notify) {
          announce(sample.dataset.title + ". " + sample.dataset.verdict + ". " + $(".verdict p", sample).textContent);
        }
      }
      advance();
    }
    player.hidden = false;
    run(activeCase, false, false);
    $(".replay", player).addEventListener("click", () => run(activeCase));
    for (const link of $$("[data-example]")) {
      link.addEventListener("click", () => run(examples.findIndex((example) => example.id === "p-" + link.dataset.example)));
    }
    reduced.addEventListener("change", () => { if (reduced.matches) run(activeCase, false, false); });
  }
  setupScenarios();

  // Resist dragging beyond the first and last patches. Leave vertical scrolling and pinch zoom to the browser.
  deck.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || event.target.closest("summary, a, button, .va-checks")) return;
    if (event.pointerType === "mouse" && event.target.closest("pre")) return;
    const element = examples[active];
    const start = new DOMMatrix(getComputedStyle(element).transform).m41;
    animations.get(element)?.cancel();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, start, element };
    deck.setPointerCapture(event.pointerId);
  });
  deck.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId || drag.element !== examples[active]) return;
    const dx = event.clientX - drag.x;
    if (!drag.dx && Math.abs(event.clientY - drag.y) > Math.abs(dx)) return;
    drag.dx = dx;
    if (reduced.matches) return;
    const limit = examples[active - Math.sign(dx)] ? 105 : 32;
    const x = drag.start + limit * Math.tanh(dx / (1.3 * limit));
    drag.element.style.transform = "translateX(" + x + "px)";
  });
  function finishDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const { dx, element } = drag;
    drag = null;
    const position = getComputedStyle(element).transform;
    element.style.transform = "";
    if (element !== examples[active]) return;
    const target = active - Math.sign(dx);
    if (event.type === "pointerup" && examples[target] && Math.abs(dx) >= Math.min(56, deck.clientWidth * .15)) {
      select(target, true);
    } else if (position !== "none") {
      animate(element, [{ transform: position }, { transform: "translateX(0)" }], 235);
    }
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) deck.addEventListener(type, finishDrag);


  // The local JSON is copied from the committed report. Only the drill-down needs a network request.
  const breakdown = $("#breakdown");
  const rules = $(".rules");
  const body = $("tbody", rules);
  const scope = $(".scope");
  const rows = new Map();
  let metrics;
  let set = "all";
  let sortKey = "detected";
  let descending = true;
  let counterFrame;
  const format = (key, value) => (key === "fixRate" || key === "precision")
    ? value.toFixed(1) + "%" : Math.round(value).toLocaleString("en-US");

  function updateCounters(overall, motion) {
    cancelAnimationFrame(counterFrame);
    const targets = {
      ...overall,
      precision: 100 * overall.verified / overall.proposed,
      fixRate: 100 * overall.verified / overall.detected,
    };
    const counters = $$("[data-stat]").map((node) => ({
      node, key: node.dataset.stat, from: Number(node.textContent.replace(/[,%]/g, "")),
    }));
    const start = performance.now();
    function frame(time) {
      const t = motion && !reduced.matches ? Math.min(1, (time - start) / 270) : 1;
      for (const { node, key, from } of counters) {
        node.textContent = format(key, targets[key] + (from - targets[key]) * (1 - t) ** 3);
      }
      if (t < 1) counterFrame = requestAnimationFrame(frame);
    }
    frame(start);
  }
  function sortRows(motion) {
    const data = (set === "all" ? metrics : metrics.bySet[set]).byRule;
    const entries = Object.entries(data).sort(([a, x], [b, y]) => {
      const diff = sortKey === "rule" ? a.localeCompare(b) : x[sortKey] - y[sortKey];
      return (descending ? -diff : diff) || a.localeCompare(b);
    });
    const was = new Map();
    for (const tr of body.rows) {
      if (motion) was.set(tr, tr.getBoundingClientRect().top);
      animations.get(tr)?.cancel();
    }
    const max = Math.max(1, ...entries.map(([, rule]) => rule.detected));
    const ordered = entries.map(([name, values]) => {
      if (!rows.has(name)) {
        const tr = document.createElement("tr");
        tr.innerHTML = '<th scope="row"></th><td><span class="rule-bar"><i></i></span><span></span></td><td></td><td></td>';
        tr.cells[0].textContent = name;
        rows.set(name, tr);
      }
      const tr = rows.get(name);
      tr.style.setProperty("--ratio", values.detected / max);
      tr.cells[1].lastElementChild.textContent = values.detected;
      tr.cells[2].textContent = values.verified;
      tr.cells[3].textContent = values.skipped;
      return tr;
    });
    body.replaceChildren(...ordered);
    for (const button of $$("[data-sort]", rules)) {
      if (button.dataset.sort === sortKey) button.parentElement.setAttribute("aria-sort", descending ? "descending" : "ascending");
      else button.parentElement.removeAttribute("aria-sort");
    }
    if (motion) {
      const positions = ordered.map((tr) => tr.getBoundingClientRect().top);
      ordered.forEach((tr, i) => {
        if (!was.has(tr)) return;
        const dy = was.get(tr) - positions[i];
        if (dy) animate(tr, [{ transform: "translateY(" + dy + "px)" }, { transform: "translateY(0)" }], 255);
      });
    }
  }
  for (const button of $$("[data-sort]", rules)) {
    button.addEventListener("click", (event) => {
      descending = sortKey === button.dataset.sort ? !descending : button.dataset.sort !== "rule";
      sortKey = button.dataset.sort;
      sortRows(canAnimate(event));
      announce("Sorted by " + button.textContent + (descending ? " descending" : " ascending"));
    });
  }
  for (const button of $$("[data-set]", scope)) {
    button.addEventListener("click", (event) => {
      if (set === button.dataset.set) return;
      set = button.dataset.set;
      for (const el of $$("[data-set]", scope)) el.setAttribute("aria-pressed", String(el === button));
      const data = set === "all" ? metrics : metrics.bySet[set];
      const motion = canAnimate(event);
      updateCounters(data.overall, motion);
      sortRows(motion);
      const { detected, verified, proposed } = data.overall;
      $("caption", rules).textContent = button.textContent + " pages, offline benchmark by rule";
      announce(button.textContent + " pages. " + detected + " findings. " + verified + " of " + proposed + " proposals verified.");
    });
  }
  async function loadRules() {
    const skeleton = $(".skeleton", breakdown);
    const error = $(".load-error", breakdown);
    const retry = error.contains(document.activeElement);
    breakdown.hidden = skeleton.hidden = scope.hidden = false;
    for (const button of $$("button", scope)) button.disabled = true;
    breakdown.setAttribute("aria-busy", "true");
    error.hidden = true;
    try {
      const response = await fetch("benchmark.json", { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error("Missing benchmark");
      const data = await response.json();
      const version = $('[data-metric="codemod.version"]').textContent;
      if (data.versions["verifa11y-core"] !== version || !data.bySet.eval || !data.bySet.dev) throw new Error("Outdated benchmark");
      metrics = data;
      sortRows(false);
      rules.hidden = false;
      for (const button of $$("button", scope)) button.disabled = false;
      if (retry) $("[aria-pressed=true]", scope).focus({ preventScroll: true });
    } catch {
      scope.hidden = true;
      error.hidden = false;
      if (retry) $("button", error).focus({ preventScroll: true });
    } finally {
      skeleton.hidden = true;
      breakdown.removeAttribute("aria-busy");
    }
  }
  $(".load-error button").addEventListener("click", loadRules);
  if (location.protocol !== "file:") loadRules();


  // Search and select a guide without moving keyboard focus out of the search input.
  const tools = $$(".tool");
  const groups = $$(".tool-group");
  const panels = $$(".tool-panel");
  const search = $("#tool-search");
  const matches = $(".matches");
  const empty = $(".no-match");
  const sidebar = $(".docs-nav");
  const guide = $("#guide");
  const saved = preference("guide");
  let selected = $("#tool-cli");
  sidebar.hidden = false;

  function revealTool(input) {
    const label = input.closest("label");
    const top = label.getBoundingClientRect().top - sidebar.getBoundingClientRect().top;
    if (top < 70 || top + label.offsetHeight > sidebar.clientHeight) sidebar.scrollTop += top - 75;
  }
  function showTool(input, motion = false, remember = false) {
    const panel = document.getElementById("p-" + input.value);
    const direction = Math.sign(tools.indexOf(input.closest(".tool")) - tools.indexOf(selected.closest(".tool")));
    input.checked = true;
    selected = input;
    for (const other of panels) {
      animations.get(other)?.cancel();
      other.hidden = other !== panel;
    }
    if (remember) preference("guide", input.value);
    if (motion && direction) slide(panel, direction);
  }
  showTool($$(".tool input").find((el) => el.value === saved) || selected);
  revealTool(selected);

  function filterTools() {
    const query = search.value.toLowerCase().trim();
    for (const tool of tools) tool.hidden = !tool.textContent.toLowerCase().includes(query);
    for (const group of groups) group.hidden = !$(".tool:not([hidden])", group);
    const visible = tools.filter((tool) => !tool.hidden);
    empty.hidden = visible.length > 0;
    matches.textContent = !query ? "" : visible.length === 1 ? "1 match" : visible.length + " matches";
    if (visible.length) {
      const current = visible.find((label) => $("input", label) === selected);
      showTool($("input", current ?? visible[0]));
    } else {
      for (const panel of panels) panel.hidden = true;
    }
    sidebar.scrollTop = 0;
  }
  search.addEventListener("input", filterTools);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && empty.hidden) {
      preference("guide", selected.value);
      selected.focus();
      revealTool(selected);
    }
  });
  $(".clear-search").addEventListener("click", () => {
    search.value = "";
    filterTools();
    search.focus();
  });
  for (const tool of tools) {
    const input = $("input", tool);
    input.addEventListener("change", () => {
      showTool(input, input.matches(":not(:focus-visible)"), true);
      revealTool(input);
    });
    input.addEventListener("click", () => preference("guide", input.value));
    tool.addEventListener("click", (event) => {
      if (event.detail && matchMedia("(max-width: 680px)").matches) {
        requestAnimationFrame(() => guide.scrollIntoView({ block: "start" }));
      }
    });
  }
  for (const link of $$("[data-tool]")) {
    link.addEventListener("click", (event) => {
      search.value = "";
      filterTools();
      showTool(document.getElementById("tool-" + link.dataset.tool), canAnimate(event), true);
      revealTool(selected);
    });
  }

  // Reset only this site's two keys. A separate confirmation needs no timed press.
  const dialog = $("#reset");
  const reset = $(".reset-link");
  const hold = $(".hold", dialog);
  const alternative = $(".alternative", dialog);
  const cancel = $(".cancel", dialog);
  let holding = false;
  let holdingFrame;
  let untimed = false;
  reset.hidden = false;
  function stopHolding() {
    holding = false;
    cancelAnimationFrame(holdingFrame);
    hold.style.removeProperty("--held");
  }
  function resetChoices() {
    stopHolding();
    preference("theme", null);
    preference("guide", null);
    setTheme(null);
    search.value = "";
    filterTools();
    showTool($("#tool-cli"));
    revealTool(selected);
    dialog.close();
    notify("Site preferences reset");
  }
  function beginHolding() {
    if (untimed || holding) return;
    holding = true;
    const start = performance.now();
    const progress = (now) => {
      if (!holding) return;
      const ratio = Math.min(1, (now - start) / 1300);
      hold.style.setProperty("--held", ratio);
      if (ratio === 1) resetChoices();
      else holdingFrame = requestAnimationFrame(progress);
    };
    holdingFrame = requestAnimationFrame(progress);
  }
  reset.addEventListener("click", (event) => {
    untimed = false;
    alternative.hidden = false;
    $("span", hold).textContent = "Hold to reset";
    dialog.showModal();
    if (canAnimate(event)) animate(dialog, [{ opacity: 0, transform: "translateY(6px) scale(.98)" }, { opacity: 1, transform: "none" }]);
  });
  hold.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || untimed) return;
    hold.setPointerCapture(event.pointerId);
    beginHolding();
  });
  hold.addEventListener("pointermove", (event) => {
    if (!holding) return;
    const r = hold.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) stopHolding();
  });
  hold.addEventListener("keydown", (event) => {
    if (!untimed && (event.key === " " || event.key === "Enter")) {
      event.preventDefault();
      if (!event.repeat) beginHolding();
    }
  });
  hold.addEventListener("keyup", (event) => {
    if (event.key === " " || event.key === "Enter") stopHolding();
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) hold.addEventListener(name, stopHolding);
  hold.addEventListener("contextmenu", (event) => { if (!untimed) event.preventDefault(); });
  hold.addEventListener("click", () => { if (untimed && dialog.open) resetChoices(); });
  alternative.addEventListener("click", () => {
    untimed = true;
    alternative.hidden = true;
    $("span", hold).textContent = "Confirm reset";
    hold.focus();
  });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", stopHolding);
  dialog.addEventListener("cancel", stopHolding);
  window.addEventListener("blur", stopHolding);
  document.addEventListener("visibilitychange", stopHolding);
  reduced.addEventListener("change", () => {
    if (!reduced.matches) return;
    for (const animation of document.getAnimations()) {
      if (animation.playState === "running" && animation.effect.getTiming().iterations !== Infinity) animation.finish();
    }
    clearTimeout(replayTimer);
    showChecks(examples[active]);
  });
})();
