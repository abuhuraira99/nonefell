import { useLayoutEffect, useRef } from 'preact/hooks';

export interface Choice<T extends string> {
  readonly id: T;
  readonly words: string;
}

/** One choice out of a few, with a pill that travels to the chosen one. */
export function Pick<T extends string>({
  choices,
  value,
  onPick,
  label,
}: {
  choices: readonly Choice<T>[];
  value: T;
  onPick: (id: T) => void;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const place = (): void => {
      const on = box.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!on || !mark.current) return;
      mark.current.style.width = `${on.offsetWidth}px`;
      mark.current.style.transform = `translateX(${on.offsetLeft}px)`;
    };
    place();
    const seen = new ResizeObserver(place);
    if (box.current) seen.observe(box.current);
    return () => seen.disconnect();
  }, [value, choices]);
  return (
    <div class="pick" role="group" aria-label={label} ref={box}>
      <span class="mark" ref={mark} />
      {choices.map((c) => (
        <button key={c.id} type="button" aria-pressed={c.id === value} onClick={() => onPick(c.id)}>
          {c.words}
        </button>
      ))}
    </div>
  );
}
