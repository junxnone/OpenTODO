import { t } from "../i18n";
import { useBackClose } from "../useBackClose";
import { openUrl } from "@tauri-apps/plugin-opener";

/** Project home page. Left empty until the repository is published. */
export const PROJECT_URL = "";

export const APP_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.1.0";

const FEATURES: [string, string][] = [
  ["本地与同步", "默认只保存在本机,无需登录;也可用 GitHub 令牌(PAT)把待办同步到你自己的私有仓库(每条待办是一个 Issue)。左下角“清单”可随时切换。"],
  ["待办管理", "标题、备注(Markdown)、优先级 P0–P3、清单、标签、子任务(树形展示,可展开)、软删除。"],
  ["时间", "开始/截止时间构成时间段;新建待办默认从现在到当天 23:59;支持提醒通知(精确闹钟)。"],
  ["视图", "年 / 月 / 周 / 日 / 列表;周、月视图显示农历和待办小圆点,月视图滚动时折叠为周。"],
  ["排序", "拖动手柄手动排序,没排过的按自动规则(优先级、截止时间)排在前面;可一键清除手动排序。"],
  ["快速新增", "支持 #清单、!p1 优先级、今天/明天/周五 等写法,一次输入完成。"],
  ["桌面小部件", "周视图小部件:勾选完成、＋快速新增、点击待办直接编辑,可调透明度和排版。"],
  ["离线可用", "无网络时先在本地生效,恢复后自动补发到 GitHub。"],
  ["中英文", "界面语言可在设置中切换。"],
];

export function AboutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  useBackClose(open, onClose);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet about" onClick={(e) => e.stopPropagation()}>
        <h2>{t("关于 OpenTODO")}</h2>
        <p className="muted">
          {t("开源清单")} · OpenTODO · {t("版本")} {APP_VERSION}
        </p>
        <p>{t("一个开源(MIT)的个人待办应用:数据由你自己掌握,可只存本机,也可存进你自己的 GitHub 仓库。")}</p>
        <section>
          <h3>{t("功能")}</h3>
          <ul className="about-list">
            {FEATURES.map(([k, v]) => (
              <li key={k}>
                <b>{t(k)}</b>
                <span className="muted small">{t(v)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3>{t("项目地址")}</h3>
          {PROJECT_URL ? (
            <button className="link" onClick={() => openUrl(PROJECT_URL)}>{PROJECT_URL}</button>
          ) : (
            <p className="muted small">{t("待补充")}</p>
          )}
        </section>
        <section>
          <h3>{t("版本说明")}</h3>
          <p className="muted small">v{APP_VERSION} — {t("首个测试版本:本地模式、GitHub 同步、多视图、提醒与桌面小部件。")}</p>
        </section>
        <div className="sheet-actions">
          <span />
          <button onClick={onClose}>{t("关闭")}</button>
        </div>
      </div>
    </div>
  );
}
