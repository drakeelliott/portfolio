// Slide viewer: shows a PDF one slide at a time.
//
// To embed a deck, put this on a page (and load this script at the bottom):
//   <div class="deck" data-pdf="../folder/my slides.pdf" data-title="My deck"></div>
// Optional: data-skip="2,23" leaves those slides out of the viewer.
// Optional: class="deck poster" for a single 3:2 poster.
// Optional: class="deck paper" for a written paper: all pages in one scrolling box.
//
// To play a video on top of a slide, put it inside the deck div:
//   <video data-slide="3" data-box="42 25 53 54" src="../folder/clip.mp4"></video>
// data-slide is the page number in the PDF. data-box is left, top, width, height in % of the slide.

const lib = new URL('pdfjs/', import.meta.url);
let pdfjs;

// Written papers: every page stacked, each drawn as it scrolls into view.
async function paper(stage, pdf) {
  stage.replaceChildren();
  const draw = async sheet => {
    const page = await pdf.getPage(Number(sheet.dataset.page));
    const base = page.getViewport({ scale: 1 });
    const view = page.getViewport({ scale: (sheet.clientWidth / base.width) * Math.min(devicePixelRatio || 1, 2) });
    const canvas = document.createElement('canvas');
    canvas.width = view.width;
    canvas.height = view.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: view }).promise;
    const text = (await page.getTextContent()).items.map(t => t.str).join(' ').replace(/\s+/g, ' ').trim();
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', text || `Page ${sheet.dataset.page}`);
    sheet.replaceChildren(canvas);
  };
  const seen = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) { seen.unobserve(e.target); draw(e.target); }
  }), { root: stage, rootMargin: '600px 0px' });
  const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
  for (let n = 1; n <= pdf.numPages; n++) {
    const sheet = Object.assign(document.createElement('div'), { className: 'sheet' });
    sheet.dataset.page = n;
    sheet.style.aspectRatio = `${first.width} / ${first.height}`;
    stage.append(sheet);
    seen.observe(sheet);
  }
  let width = stage.clientWidth, timer;
  new ResizeObserver(() => {
    if (Math.abs(stage.clientWidth - width) < 2) return;
    width = stage.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(() => stage.querySelectorAll('.sheet').forEach(s => { seen.unobserve(s); seen.observe(s); }), 150);
  }).observe(stage);
}

async function open(deck) {
  const url = new URL(deck.dataset.pdf, location.href).href;
  const title = deck.dataset.title || 'Slides';
  const videos = [...deck.querySelectorAll('video')];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const skip = (deck.dataset.skip || '').split(',').map(Number);

  deck.innerHTML = `
    <div class="deck-stage" tabindex="0" role="group" aria-label="${title}"><p class="deck-msg">Loading slides…</p></div>
    <div class="deck-bar">
      <button type="button" class="deck-prev" aria-label="Previous slide">←</button>
      <span class="deck-count" aria-live="polite"></span>
      <button type="button" class="deck-next" aria-label="Next slide">→</button>
      <button type="button" class="deck-full">Full screen</button>
    </div>`;
  const $ = s => deck.querySelector(s);
  const stage = $('.deck-stage'), prev = $('.deck-prev'), next = $('.deck-next'), full = $('.deck-full');

  let pdf;
  try {
    pdfjs ??= await import(new URL('pdf.min.mjs', lib));
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', lib).href;
    pdf = await pdfjs.getDocument({ url }).promise;
  } catch (err) {
    console.error(err);
    stage.innerHTML = `<p class="deck-msg"><a href="${url}">Open ${title} (PDF)</a></p>`;
    $('.deck-bar').remove();
    return;
  }

  if (deck.requestFullscreen) {
    full.onclick = () => document.fullscreenElement ? document.exitFullscreen() : deck.requestFullscreen();
    document.addEventListener('fullscreenchange', () => {
      full.textContent = document.fullscreenElement === deck ? 'Exit full screen' : 'Full screen';
      stage.focus();
    });
  } else full.remove();                         // iPhones: the PDF link below covers this

  if (deck.classList.contains('paper')) {
    prev.remove(); next.remove(); $('.deck-count').remove();
    return paper(stage, pdf);
  }

  const slides = Array.from({ length: pdf.numPages }, (_, i) => i + 1).filter(n => !skip.includes(n));
  let at = 0, ticket = 0;

  async function draw() {
    const mine = ++ticket;
    const page = await pdf.getPage(slides[at]);
    const base = page.getViewport({ scale: 1 });
    const box = stage.getBoundingClientRect();
    const fit = Math.min(box.width / base.width, box.height / base.height);
    const view = page.getViewport({ scale: Math.min(fit * Math.min(devicePixelRatio || 1, 2), 5) });
    const canvas = document.createElement('canvas');
    canvas.width = view.width;
    canvas.height = view.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: view }).promise;
    const text = (await page.getTextContent()).items.map(t => t.str).join(' ').replace(/\s+/g, ' ').trim();
    const links = (await page.getAnnotations()).filter(a => a.url);
    if (mine !== ticket) return;               // a newer slide was requested meanwhile

    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', text || `Slide ${at + 1}`);
    stage.replaceChildren(canvas);

    // keep links on the slide clickable
    const offX = (box.width - base.width * fit) / 2, offY = (box.height - base.height * fit) / 2;
    for (const a of links) {
      const [x1, y1, x2, y2] = base.convertToViewportRectangle(a.rect);
      const el = Object.assign(document.createElement('a'), { className: 'hot', href: a.url, target: '_blank', rel: 'noopener' });
      el.setAttribute('aria-label', a.url);
      el.style.cssText = `left:${offX + Math.min(x1, x2) * fit}px;top:${offY + Math.min(y1, y2) * fit}px;width:${Math.abs(x2 - x1) * fit}px;height:${Math.abs(y2 - y1) * fit}px`;
      stage.append(el);
    }

    // videos that belong on this slide
    for (const v of videos.filter(v => Number(v.dataset.slide) === slides[at])) {
      const [l, t, w, h] = v.dataset.box.split(' ').map(n => n / 100);
      Object.assign(v, { muted: true, loop: true, playsInline: true, controls: true });
      v.style.cssText = `left:${offX + l * base.width * fit}px;top:${offY + t * base.height * fit}px;width:${w * base.width * fit}px;height:${h * base.height * fit}px`;
      stage.append(v);
      if (!still) v.play().catch(() => {});
    }

    $('.deck-count').textContent = `${at + 1} / ${slides.length}`;
    prev.disabled = at === 0;
    next.disabled = at === slides.length - 1;
    if (at + 1 < slides.length) pdf.getPage(slides[at + 1]);   // warm up the next one
  }
  const go = step => {
    const to = Math.max(0, Math.min(slides.length - 1, at + step));
    if (to !== at) { at = to; draw(); }
  };

  prev.onclick = () => go(-1);
  next.onclick = () => go(1);
  deck.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  });
  let x0 = null;
  stage.addEventListener('touchstart', e => { x0 = e.touches.length === 1 && e.target.tagName !== 'VIDEO' ? e.touches[0].clientX : null; }, { passive: true });
  stage.addEventListener('touchend', e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
    x0 = null;
  });

  if (slides.length === 1) { prev.remove(); next.remove(); $('.deck-count').hidden = true; }

  let timer;
  new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(draw, 120); }).observe(stage);
}

document.querySelectorAll('.deck').forEach(open);
