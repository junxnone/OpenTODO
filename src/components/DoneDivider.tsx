/**
 * "—— 显示已完成(3) ——": a divider line with the label in the middle. The whole row (the lines
 * too) toggles the finished todos.
 */
import { t } from "../i18n";

export function DoneDivider({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  if (count === 0) return null;
  return (
    <button type="button" className="done-divider" aria-expanded={open} onClick={onToggle}>
      <span className="line" />
      <span className="label">
        {open ? t("隐藏已完成({n})", { n: count }) : t("显示已完成({n})", { n: count })}
      </span>
      <span className="line" />
    </button>
  );
}
