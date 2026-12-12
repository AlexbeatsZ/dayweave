import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, type LucideIcon } from 'lucide-react';
import { IconAction } from '../../components/IconAction';
import './CardActionMenu.css';

const MenuSelection = createContext<{
  selected: string | null;
  select: Dispatch<SetStateAction<string | null>>;
} | null>(null);

export function CardActionMenus({ children }: { children: ReactNode }) {
  const [selected, select] = useState<string | null>(null);
  return <MenuSelection.Provider value={{ selected, select }}>{children}</MenuSelection.Provider>;
}

type MenuAction = {
  label: string;
  run: () => void;
  icon: LucideIcon;
  destructive?: boolean;
};

export function CardActionMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const startAtLast = useRef(false);
  const { selected, select } = useContext(MenuSelection)!;
  const open = selected === id;
  const dismiss = useCallback(
    (restoreFocus = true) => {
      select((current) => (current === id ? null : current));
      if (restoreFocus) trigger.current?.focus({ preventScroll: true });
    },
    [id, select],
  );

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = trigger.current!;
    const menu = panel.current!;
    const scrollport = anchor.closest('.phone-content');
    const viewport = window.visualViewport;

    const position = () => {
      const margin = 8;
      const gap = 4;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const clip = scrollport?.getBoundingClientRect();
      const target = anchor.getBoundingClientRect();
      const top = Math.max(viewportTop, clip?.top ?? viewportTop);
      const bottom = Math.min(viewportBottom, clip?.bottom ?? viewportBottom);
      if (target.bottom <= top || target.top >= bottom) {
        dismiss(false);
        return;
      }

      const minLeft = viewportLeft + margin;
      menu.style.maxWidth = `${viewportWidth - 2 * margin}px`;
      const left = Math.max(
        minLeft,
        Math.min(
          target.right - menu.offsetWidth,
          viewportLeft + viewportWidth - margin - menu.offsetWidth,
        ),
      );
      const above = Math.max(0, target.top - gap - top - margin);
      const below = Math.max(0, bottom - margin - target.bottom - gap);
      const height = menu.scrollHeight;
      const opensUp = height > below && above > below;
      const maxHeight = opensUp ? above : below;
      menu.style.maxHeight = `${maxHeight}px`;
      menu.style.left = `${left}px`;
      menu.style.top = `${opensUp ? target.top - gap - Math.min(height, maxHeight) : target.bottom + gap}px`;
    };
    position();
    const items = menu.querySelectorAll('button');
    items[startAtLast.current ? items.length - 1 : 0]?.focus();

    const inside = (target: EventTarget | null) =>
      target instanceof Node && (anchor.contains(target) || menu.contains(target));
    const pointerDown = (event: PointerEvent) => {
      if (!inside(event.target)) dismiss();
    };
    const focusIn = (event: FocusEvent) => {
      if (!inside(event.target)) dismiss(false);
    };
    const back = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') back(event);
    };
    document.addEventListener('pointerdown', pointerDown, true);
    document.addEventListener('focusin', focusIn);
    document.addEventListener('keydown', escape, true);
    document.addEventListener('clearlist:back', back, true);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    return () => {
      document.removeEventListener('pointerdown', pointerDown, true);
      document.removeEventListener('focusin', focusIn);
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('clearlist:back', back, true);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
    };
  }, [open, dismiss]);

  return (
    <>
      <IconAction
        ref={trigger}
        label={label}
        className="card-action-trigger"
        aria-haspopup="menu"
        aria-controls={open ? `${id}-menu` : undefined}
        aria-expanded={open}
        data-no-swipe
        onClick={() => {
          if (open) dismiss();
          else {
            startAtLast.current = false;
            select(id);
          }
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          startAtLast.current = event.key === 'ArrowUp';
          select(id);
        }}
      >
        <MoreHorizontal aria-hidden />
      </IconAction>
      {open &&
        createPortal(
          <div
            ref={panel}
            id={`${id}-menu`}
            className="card-action-menu"
            role="menu"
            aria-label={label}
            data-no-swipe
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Tab') {
                dismiss();
                return;
              }
              const items = Array.from(event.currentTarget.querySelectorAll('button'));
              const current = Math.max(
                0,
                items.indexOf(document.activeElement as HTMLButtonElement),
              );
              const last = items.length - 1;
              const focusByKey = new Map([
                ['ArrowDown', (current + 1) % items.length],
                ['ArrowUp', (current + last) % items.length],
                ['Home', 0],
                ['End', last],
              ]);
              const next = focusByKey.get(event.key);
              if (next === undefined) return;
              event.preventDefault();
              items[next].focus();
            }}
          >
            {actions.map(({ label, run, icon: Icon, destructive }) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={destructive ? 'destructive' : undefined}
                onClick={() => {
                  dismiss();
                  run();
                }}
              >
                <Icon aria-hidden />
                {label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
