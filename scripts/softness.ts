import { chromium, type Page } from '@playwright/test';

/**
 * Opens every screen in a headless browser and measures whether it is soft.
 *
 *   node scripts/softness.ts http://localhost:5202/ http://localhost:5202/check/ ...
 *
 * An element can carry data-hard="reason" to be left out, itself and not what is in it. Every exception is
 * printed with its reason.
 */
export interface Hard {
  readonly rule: string;
  readonly where: string;
  readonly found: string;
}

export async function measure(page: Page): Promise<{ hard: Hard[]; excused: string[] }> {
  return page.evaluate(() => {
    const hard: { rule: string; where: string; found: string }[] = [];
    const excused = new Set<string>();
    const name = (e: Element): string =>
      `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).slice(0, 2).join('.')}` : ''}`;
    const add = (rule: string, e: Element, found: string): void => {
      const why = e.getAttribute('data-hard');
      if (why) excused.add(`${name(e)}: ${why}`);
      else hard.push({ rule, where: name(e), found });
    };
    const alpha = (c: string): number => {
      if (c === 'transparent') return 0;
      const m = /rgba?\([^)]*?[,/]\s*([\d.]+)\)$/.exec(c);
      return c.startsWith('rgba') || c.includes('/') ? Number(m?.[1] ?? 1) : 1;
    };
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgb = (c: string): [number, number, number, number] => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = c;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data] as [number, number, number, number];
    };
    const radius = (s: CSSStyleDeclaration, r: DOMRect): number => {
      const list = [
        s.borderTopLeftRadius,
        s.borderTopRightRadius,
        s.borderBottomRightRadius,
        s.borderBottomLeftRadius,
      ].map((v) =>
        v.includes('%') ? (parseFloat(v) / 100) * Math.min(r.width, r.height) : parseFloat(v),
      );
      return Math.min(...list);
    };
    const shadows = new Set<string>();
    const ground = getComputedStyle(document.body).backgroundColor;
    const boxes: { e: Element; r: DOMRect; radius: number }[] = [];

    for (const e of document.querySelectorAll('body *')) {
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      if (
        s.visibility === 'hidden' ||
        s.display === 'none' ||
        Number(s.opacity) === 0 ||
        r.width < 1 ||
        r.height < 1
      )
        continue;
      if (e.closest('svg') && e.tagName !== 'svg') {
        const width = parseFloat(s.strokeWidth);
        if (
          s.stroke !== 'none' &&
          width >= 1.5 &&
          ['path', 'line', 'polyline'].includes(e.tagName)
        ) {
          if (s.strokeLinecap === 'butt' && !/z\s*$/i.test(e.getAttribute('d') ?? ''))
            add('lines end round', e, 'butt ends');
          if (s.strokeLinejoin === 'miter' && /[LlHhVv]/.test(e.getAttribute('d') ?? ''))
            add('lines bend round', e, 'mitred corners');
        }
        continue;
      }
      const filled = alpha(s.backgroundColor) > 0.04 && s.backgroundColor !== ground;
      const sides = ['Top', 'Right', 'Bottom', 'Left'].filter(
        (side) =>
          parseFloat(s[`border${side}Width` as 'borderTopWidth']) > 0 &&
          s[`border${side}Style` as 'borderTopStyle'] !== 'none' &&
          alpha(s[`border${side}Color` as 'borderTopColor']) > 0.04,
      );
      const inTable = e.closest('table') !== null;
      const shape = filled || sides.length === 4;
      if (shape && r.width > 24 && r.height > 4 && !['HTML', 'BODY'].includes(e.tagName)) {
        const have = radius(s, r);
        const want = Math.min(10, r.height / 2 - 0.5);
        const cell = inTable && ['TD', 'TH', 'TR'].includes(e.tagName);
        const whole = r.width >= innerWidth - 1 && r.height >= innerHeight * 0.6;
        if (!cell && !whole && have < want)
          add(
            'corners of at least 10',
            e,
            `${have}px on ${Math.round(r.width)} x ${Math.round(r.height)}`,
          );
        if (!cell && !whole && have < 24 && r.width >= 420 && r.height >= 260)
          add(
            'sheets of at least 24',
            e,
            `${have}px on ${Math.round(r.width)} x ${Math.round(r.height)}`,
          );
        if (filled && r.width >= innerWidth * 0.96 && r.height < 140 && r.top < 8 && have < 10)
          add('no solid bar across the top', e, `${Math.round(r.height)}px tall`);
        if (!cell) boxes.push({ e, r, radius: have });
      }
      if (inTable && ['TD', 'TH'].includes(e.tagName) && sides.length === 4)
        add('no boxed cells', e, 'a line on all four sides');
      if (
        !inTable &&
        (sides.length === 1 || sides.length === 2) &&
        r.width > 24 &&
        !['HR', 'INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName)
      )
        add(
          'space or tint between rows, no lines',
          e,
          `line at ${sides.join(' and ').toLowerCase()}`,
        );
      if (s.boxShadow !== 'none') {
        for (const part of s.boxShadow.split(/,(?![^(]*\))/)) {
          const n = part
            .replace(/rgba?\([^)]*\)|color\([^)]*\)|oklch\([^)]*\)|inset/g, '')
            .trim()
            .split(/\s+/)
            .map(parseFloat);
          if (part.includes('inset') || (n[0] === 0 && n[1] === 0 && n[2] === 0)) continue;
          if ((n[2] ?? 0) === 0) add('no hard shadow', e, part.trim());
          shadows.add(part.trim());
        }
      }
      const own = [...e.childNodes]
        .filter((c) => c.nodeType === 3)
        .map((c) => c.textContent ?? '')
        .join(' ')
        .trim();
      if (own) {
        if (s.textTransform === 'uppercase') add('no capitals', e, own.slice(0, 40));
        const shout = own.match(/\b[A-Z]{5,}\b/);
        if (shout && !e.closest('code, pre, [data-value]')) add('no capitals', e, own.slice(0, 40));
        const [a, b, c] = rgb(s.color);
        if (a + b + c === 0) add('no pure black', e, own.slice(0, 40));
      }
      if (filled) {
        const [a, b, c, o] = rgb(s.backgroundColor);
        if (o === 255 && a + b + c === 0) add('no pure black', e, 'background');
      }
    }
    // Corners inside corners should run parallel.
    for (const inner of boxes) {
      const outer = boxes.filter((o) => o.e !== inner.e && o.e.contains(inner.e)).at(-1);
      if (!outer) continue;
      const left = inner.r.left - outer.r.left;
      const top = inner.r.top - outer.r.top;
      if (Math.abs(left - top) > 3 || left < 2 || left > 22) continue;
      const want = Math.max(10, outer.radius - left);
      if (
        Math.abs(Math.min(inner.radius, inner.r.height / 2) - Math.min(want, inner.r.height / 2)) >
        6
      )
        add(
          'inner corner = outer minus the gap',
          inner.e,
          `${Math.round(inner.radius)}px inside ${Math.round(outer.radius)}px with a gap of ${Math.round(left)}`,
        );
    }
    if (shadows.size > 1)
      hard.push({ rule: 'one shadow', where: 'page', found: [...shadows].join(' | ') });
    return { hard, excused: [...excused] };
  });
}

if (import.meta.main) {
  const urls = process.argv.slice(2);
  const browser = await chromium.launch();
  let bad = 0;
  for (const scheme of ['light', 'dark'] as const) {
    for (const width of [1440, 1024, 768, 390]) {
      const page = await browser.newPage({
        viewport: { width, height: width < 500 ? 844 : 900 },
        colorScheme: scheme,
        reducedMotion: 'reduce',
      });
      for (const url of urls) {
        const answer = await page.goto(url, { waitUntil: 'networkidle' });
        if (!answer?.ok()) throw new Error(`${url} answered ${answer?.status() ?? 'nothing'}`);
        await page.waitForTimeout(300);
        const { hard, excused } = await measure(page);
        bad += hard.length;
        const seen = new Map<string, number>();
        for (const h of hard)
          seen.set(
            `${h.rule}: ${h.where} (${h.found})`,
            (seen.get(`${h.rule}: ${h.where} (${h.found})`) ?? 0) + 1,
          );
        console.log(`${hard.length === 0 ? 'soft' : 'HARD'}  ${width} ${scheme} ${url}`);
        for (const [line, n] of seen) console.log(`      ${line}${n > 1 ? ` x${n}` : ''}`);
        for (const x of excused) console.log(`      excused: ${x}`);
      }
      await page.close();
    }
  }
  await browser.close();
  process.exit(bad === 0 ? 0 : 1);
}
