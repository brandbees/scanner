export const REPORT_CSS = `
:root {
  --bg: #eef2f7;
  --bg-grad: linear-gradient(160deg, #e8f0fa 0%, #eef2f7 40%, #f5f7fa 100%);
  --card: #ffffff;
  --border: #dce4ee;
  --text: #0c1222;
  --muted: #5c6b82;
  --brand: #1a5fb4;
  --brand-dark: #134a8c;
  --brand-light: #e8f2fc;
  --accent: #ea580c;
  --link: #1a5fb4;
  --shadow: 0 4px 24px rgba(12,18,34,.06);
  --shadow-lg: 0 12px 40px rgba(12,18,34,.1);
}
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
html { scroll-behavior: smooth; }
body {
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: var(--bg-grad);
  background-attachment: fixed;
  color: var(--text);
  line-height: 1.65;
  font-size: 16px;
  min-height: 100vh;
}
a { color: var(--link); text-decoration: none; }
a:hover { text-decoration: underline; }
.wrap { max-width: 1040px; margin: 0 auto; padding: 24px 20px 88px; }
.topbar {
  display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px;
  background: var(--card); border: 1px solid var(--border); border-radius: 16px;
  padding: 16px 24px; margin-bottom: 24px; box-shadow: var(--shadow);
}
.topbar img { max-width: 200px; height: auto; display: block; }
.topbar-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.btn-nav, .btn-primary, .cta-btn {
  display: inline-flex; align-items: center; gap: 6px; font-weight: 700; font-size: 14px;
  padding: 11px 22px; border-radius: 10px; text-decoration: none; white-space: nowrap;
  transition: transform .15s, box-shadow .15s;
}
.btn-nav { background: var(--brand); color: #fff; box-shadow: 0 4px 14px rgba(26,95,180,.25); }
.btn-nav:hover { transform: translateY(-1px); text-decoration: none; color: #fff; }
.btn-nav--outline { background: #fff; color: var(--brand); border: 2px solid var(--brand); box-shadow: none; }
.btn-nav--outline:hover { background: var(--brand-light); color: var(--brand); }
.btn-primary { background: var(--accent); color: #fff; }
.cta-btn { color: #fff; border: none; cursor: pointer; }
.cta-btn--blue { background: var(--brand); }
.cta-btn--lg { padding: 14px 28px; font-size: 15px; background: var(--brand); color: #fff; box-shadow: 0 6px 20px rgba(26,95,180,.3); }
.hero { display: grid; grid-template-columns: 1.15fr 1fr; gap: 20px; margin-bottom: 24px; align-items: start; }
@media (max-width: 860px) { .hero { grid-template-columns: 1fr; } }
.hero-main, .hero-side, .card {
  background: var(--card); border: 1px solid var(--border); border-radius: 18px; box-shadow: var(--shadow);
}
.hero-main { padding: 36px 32px; border-top: 4px solid var(--brand); }
.hero-side { padding: 18px; overflow: hidden; }
.fix-first {
  background: var(--brand-light); border: 1px solid #b8d4f0; border-left: 4px solid var(--brand);
  border-radius: 14px; padding: 16px 20px; margin-bottom: 24px; box-shadow: var(--shadow);
}
.fix-first__head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 14px; margin-bottom: 10px; }
.fix-first__head h2 { font-size: 1.05rem; font-weight: 900; margin: 0; color: var(--brand-dark); }
.fix-first__head p { margin: 0; color: #64748b; font-size: 13px; }
.fix-first__list { display: grid; gap: 6px; margin: 0; padding: 0; }
.fix-first__item {
  background: #fff; border: 1px solid var(--border); border-radius: 8px; overflow: hidden;
}
.fix-first__sum {
  display: flex; gap: 10px; align-items: center; padding: 8px 12px; cursor: pointer; list-style: none;
}
.fix-first__sum::-webkit-details-marker { display: none; }
.fix-first__check {
  flex-shrink: 0; width: 18px; height: 18px; border-radius: 4px;
  border: 2px solid var(--brand); background: #fff;
}
.fix-first__title { flex: 1; min-width: 0; font-size: 14px; font-weight: 700; color: var(--text); line-height: 1.3; }
.fix-first__count {
  flex-shrink: 0; font-size: 11px; font-weight: 700; color: #64748b; background: #f1f5f9;
  padding: 2px 8px; border-radius: 999px;
}
.fix-first__area {
  flex-shrink: 0; font-size: 10px; font-weight: 800; text-transform: uppercase;
  letter-spacing: .04em; color: var(--brand); background: var(--brand-light); padding: 2px 8px; border-radius: 999px;
}
.fix-first__chevron {
  flex-shrink: 0; width: 22px; height: 22px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center;
  background: var(--brand-light); color: var(--brand); font-size: 10px; font-weight: 900; transition: transform .15s;
}
.fix-first__item[open] .fix-first__chevron { transform: rotate(180deg); }
.fix-first__detail { padding: 0 12px 12px 40px; border-top: 1px solid #eef2f7; }
.fix-first__finding { margin: 10px 0 6px; font-size: 13px; color: #475569; line-height: 1.45; }
.fix-first__rec { margin: 0 0 10px; font-size: 13px; color: #334155; line-height: 1.45; }
.fix-first__pages-label { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; color: #94a3b8; margin-bottom: 6px; }
.fix-first__group { margin-bottom: 10px; }
.fix-first__group-label { font-size: 12px; font-weight: 700; color: #64748b; margin-bottom: 4px; font-style: italic; }
.fix-first__urls { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.fix-first__urls a {
  display: flex; flex-direction: column; gap: 1px; padding: 6px 10px; border-radius: 8px;
  background: #f8fafc; border: 1px solid #e2e8f0; text-decoration: none;
}
.fix-first__urls a:hover { border-color: #b8d4f0; background: #eff6ff; }
.fix-first__path { font-size: 13px; font-weight: 700; color: var(--brand); }
.fix-first__full { font-size: 11px; color: #94a3b8; word-break: break-all; }
.eyebrow {
  display: inline-flex; align-items: center; gap: 6px; background: var(--brand-light); color: var(--brand);
  border: 1px solid #b8d4f0; border-radius: 999px; padding: 6px 14px;
  font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; margin-bottom: 16px;
}
.hero-title { font-size: clamp(1.35rem, 2.8vw, 1.85rem); font-weight: 900; line-height: 1.18; margin-bottom: 12px; letter-spacing: -.025em; }
.hero-title .accent { color: var(--brand); }
.hero-desc { color: var(--muted); font-size: 17px; margin-bottom: 16px; max-width: 42ch; }
.hero-narrative { color: #334155; font-size: 16px; line-height: 1.75; margin-bottom: 20px; max-width: 52ch; }
.hero-narrative p { margin: 0 0 14px; }
.hero-narrative p:last-child { margin-bottom: 0; }
.hero-narrative strong { color: var(--text); font-weight: 800; }
.hero-narrative mark { background: #fff3cd; color: #7c4a03; padding: 1px 6px; border-radius: 4px; font-weight: 700; }
.hero-highlights { display: grid; gap: 10px; margin-bottom: 18px; width: 100%; }
.hl-chip { border-radius: 12px; padding: 14px 12px; border: 1px solid var(--border); background: #f8fafc; text-align: center; min-width: 0; }
.hl-chip__v { display: block; font-size: 1.2rem; font-weight: 900; line-height: 1.1; }
.hl-chip__l { display: block; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; margin-top: 6px; }
.hl-chip--good { background: #ecfdf5; border-color: #86efac; } .hl-chip--good .hl-chip__v { color: #15803d; }
.hl-chip--warn { background: #fffbeb; border-color: #fde047; } .hl-chip--warn .hl-chip__v { color: #a16207; }
.hl-chip--bad { background: #fef2f2; border-color: #fca5a5; } .hl-chip--bad .hl-chip__v { color: #b91c1c; }
.hero-priorities { background: var(--brand-light); border: 1px solid #b8d4f0; border-radius: 12px; padding: 14px 16px; margin-bottom: 0; }
.hero-priorities__label { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; color: var(--brand-dark); margin-bottom: 8px; }
.hero-priorities__list { list-style: none; display: flex; flex-direction: column; gap: 6px; }
.hero-priorities__list li { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; color: #1e293b; }
.hero-priorities__list .pnum { width: 20px; height: 20px; border-radius: 6px; background: var(--brand); color: #fff; font-size: 11px; font-weight: 800; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.hero-url { font-weight: 700; color: var(--brand); word-break: break-all; font-size: 14px; }
.status-banner { display: flex; gap: 14px; align-items: flex-start; background: #fff7ed; border: 1px solid #fdba74; border-left: 5px solid #ea580c; border-radius: 14px; padding: 18px 20px; margin-bottom: 20px; box-shadow: var(--shadow); }
.status-banner__icon { width: 30px; height: 30px; border-radius: 50%; background: #ea580c; color: #fff; font-weight: 900; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.status-banner strong { font-size: 15px; }
.status-banner p { color: #7c4a03; font-size: 14px; margin: 6px 0 8px; }
.status-banner__cta { font-weight: 700; font-size: 14px; }
.fold-section { background: var(--card); border: 1px solid var(--border); border-radius: 14px; margin-bottom: 10px; box-shadow: var(--shadow); overflow: hidden; }
.fold-section__sum { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 16px 22px; cursor: pointer; list-style: none; font-size: 15px; }
.fold-section__sum::-webkit-details-marker { display: none; }
.fold-section__sub { display: block; font-size: 12.5px; color: #94a3b8; font-weight: 500; margin-top: 2px; }
.fold-chevron {
  flex-shrink: 0; width: 34px; height: 34px; border-radius: 10px;
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--brand-light); color: var(--brand); border: 1px solid #b8d4f0;
  font-size: 14px; font-weight: 900; line-height: 1; transition: transform .2s, background .15s;
}
.fold-section__sum:hover .fold-chevron { background: var(--brand); color: #fff; border-color: var(--brand); }
.fold-section[open] .fold-chevron { transform: rotate(180deg); }
.fold-section__body { padding: 0 22px 20px; }
.fold-section__body .card { box-shadow: none; border: none; padding: 0; margin: 0; }
.preview-frame { border-radius: 12px; overflow: hidden; border: 1px solid var(--border); background: #f4f7fb; }
.preview-img {
  width: 100%; border-radius: 0; border: none;
  display: block; aspect-ratio: 16/10; object-fit: cover; object-position: top; background: #f4f7fb;
}
.preview-img--empty { display: flex; align-items: center; justify-content: center; color: #94a3b8; font-size: 14px; }
.preview-title { font-size: 1.82rem; font-weight: 800; color: var(--text); line-height: 1.25; margin-bottom: 12px; letter-spacing: -.01em; }
.preview-url {
  display: block; text-align: center; margin: 12px 0 16px; font-weight: 700; color: var(--brand);
  font-size: 13px; word-break: break-all; text-decoration: none;
}
.preview-url:hover { text-decoration: underline; }
.grade-panel { margin-bottom: 14px; }
.grade-panel__badge {
  display: flex; align-items: center; gap: 18px; padding: 16px 18px;
  border-radius: 16px; border: 2px solid var(--border); background: linear-gradient(135deg, #fff 0%, #f8fafc 100%);
}
.grade-panel__letter { font-size: 64px; font-weight: 900; line-height: .9; letter-spacing: -.04em; min-width: 1.1ch; }
.grade-panel__label { font-size: 11px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: .08em; }
.grade-panel__score { font-size: 1.35rem; font-weight: 900; margin-top: 2px; }
.grade-panel__status { font-size: 13px; font-weight: 600; color: #64748b; margin-top: 2px; }
.meta-panel { padding: 4px 0 0; }
.meta-label { font-size: 11px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: .08em; }
.meta-grade-row { display: flex; align-items: center; gap: 16px; }
.meta-grade { font-size: 76px; font-weight: 900; line-height: .95; letter-spacing: -.04em; }
.issues-head { font-size: 14px; font-weight: 800; color: var(--text); margin-bottom: 10px; letter-spacing: -.01em; }
.sev-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.exec-panel {
  background: linear-gradient(135deg, #fff 0%, var(--brand-light) 100%);
  border: 1px solid #b8d4f0; border-left: 5px solid var(--brand);
  border-radius: 18px; padding: 28px 30px; margin-bottom: 24px; box-shadow: var(--shadow);
}
.exec-panel h2 { font-size: 1.2rem; font-weight: 900; margin-bottom: 14px; color: var(--brand-dark); }
.exec-list { list-style: none; }
.exec-list li { padding: 10px 0 10px 24px; position: relative; border-bottom: 1px solid rgba(26,95,180,.1); font-size: 15px; }
.exec-list li:last-child { border-bottom: none; }
.exec-list li::before { content: ""; position: absolute; left: 0; top: 1.15em; width: 8px; height: 8px; border-radius: 50%; background: var(--brand); }
.scores-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 20px; }
@media (max-width: 700px) { .scores-row { grid-template-columns: repeat(2, 1fr); } }
.score-card { background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 22px 14px; text-align: center; box-shadow: var(--shadow); }
.score-card--lg { padding: 28px 16px 22px; border-radius: 18px; }
.score-card--lg svg { display: block; margin: 0 auto; }
.score-card--link {
  display: block; text-decoration: none; color: inherit;
  transition: transform .18s ease, box-shadow .18s ease, border-color .18s ease;
}
.score-card--link:hover {
  transform: translateY(-3px); text-decoration: none; color: inherit;
  border-color: #b8d4f0; box-shadow: 0 12px 28px rgba(26,95,180,.12);
}
.score-card--link:hover .score-card__go { color: var(--brand); opacity: 1; }
.score-card--link:focus-visible { outline: 2px solid var(--brand); outline-offset: 3px; }
.score-card__go {
  margin-top: 10px; font-size: 12px; font-weight: 700; color: #94a3b8; opacity: .85; transition: color .15s, opacity .15s;
}
.score-label { font-size: 11px; color: #94a3b8; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; margin-top: 8px; }
.score-card--lg .score-label { font-size: 12px; margin-top: 12px; letter-spacing: .07em; }
.score-sub { font-size: 13px; font-weight: 600; margin-top: 4px; }
.score-card--lg .score-sub { font-size: 15px; margin-top: 6px; font-weight: 700; }
.section-head { margin: 30px 0 14px; padding-top: 14px; border-top: 2px solid var(--border); }
.section-head:first-of-type { border-top: none; }
.section-eyebrow { font-size: 11px; font-weight: 800; color: var(--brand); text-transform: uppercase; letter-spacing: .08em; margin-bottom: 6px; }
.section-title { font-size: 1.45rem; font-weight: 900; letter-spacing: -.025em; color: var(--text); }
.section-sub { color: var(--muted); font-size: 15px; margin-top: 8px; max-width: 68ch; }
.major-grid { display: grid; gap: 16px; margin-bottom: 20px; }
.major-card {
  background: var(--card); border: 1px solid var(--border); border-radius: 16px;
  padding: 22px 24px; border-left: 5px solid var(--accent); box-shadow: var(--shadow);
  max-width: 100%; min-width: 0;
}
.major-card { border-left-color: var(--accent); }
.major-card__top { display: flex; gap: 16px; min-width: 0; }
.major-card__body { min-width: 0; flex: 1; }
.major-num {
  width: 36px; height: 36px; border-radius: 10px; background: var(--accent); color: #fff;
  font-weight: 900; font-size: 16px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.major-card__head { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 10px; }
.major-card__head h3 { font-size: 1.1rem; font-weight: 800; flex: 1; min-width: 0; }
.major-evidence { color: var(--muted); font-size: 15px; margin-bottom: 10px; overflow-wrap: anywhere; }
.major-fix { font-size: 14px; color: #334155; margin-bottom: 14px; padding: 10px 14px; background: #f8fafc; border-radius: 10px; border: 1px solid var(--border); overflow-wrap: anywhere; }
.cta-strip {
  display: flex; flex-wrap: wrap; gap: 20px; align-items: center; justify-content: space-between;
  background: linear-gradient(135deg, var(--brand-dark), var(--brand)); color: #fff;
  border-radius: 16px; padding: 24px 28px; margin-bottom: 28px; box-shadow: var(--shadow-lg);
}
.cta-strip p { font-size: 14px; opacity: .9; margin-top: 4px; }
.cta-strip .cta-btn--lg { background: #fff; color: var(--brand-dark); }
.card { padding: 26px 28px; margin-bottom: 18px; max-width: 100%; }
.card--muted { background: #f8fafc; }
.card--success { border-color: #86efac; background: #f0fdf4; }
.card h3 { font-size: 1.15rem; font-weight: 900; margin-bottom: 8px; }
.card-lead { color: var(--muted); font-size: 14px; margin-bottom: 18px; line-height: 1.55; }
.card-foot { font-size: 12px; color: #94a3b8; margin-top: 16px; }
.card-stat-row, .crawl-summary { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; }
.mini-stat { background: #f4f7fb; border: 1px solid var(--border); border-radius: 12px; padding: 12px 18px; min-width: 90px; text-align: center; }
.mini-stat__n { font-size: 1.5rem; font-weight: 900; color: var(--brand); }
.mini-stat__l { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: #94a3b8; }
.lh-rings { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 14px; margin: 16px 0; }
@media (max-width: 600px) { .lh-rings { grid-template-columns: repeat(2, 1fr); } }
.lh-ring { text-align: center; padding: 20px 14px; background: #f8fafc; border-radius: 16px; border: 1px solid var(--border); display: flex; flex-direction: column; align-items: center; justify-content: center; }
.lh-ring svg { width: 100%; height: auto; max-width: 128px; }
.lh-ring__label { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; color: #64748b; margin-bottom: 10px; }
.lh-ring__score { font-size: 15px; font-weight: 800; margin-top: 8px; }
.lh-run { margin-bottom: 24px; padding-bottom: 20px; border-bottom: 1px solid var(--border); }
.lh-run:last-child { border-bottom: none; margin-bottom: 0; padding-bottom: 0; }
.lh-run__title { font-size: 1rem; font-weight: 800; margin-bottom: 12px; }
.cwv-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.cwv-pill { background: var(--brand-light); border: 1px solid #b8d4f0; border-radius: 8px; padding: 8px 12px; font-size: 13px; }
.cwv-pill span { color: #64748b; margin-right: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; }
.lh-opp { padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; margin-bottom: 8px; background: #fafbfc; }
.lh-opp__head { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 6px; font-size: 14px; }
.lh-opp p { font-size: 13px; color: var(--muted); }
.lh-opps h5 { font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: #94a3b8; margin-bottom: 10px; }
.page-folds { display: flex; flex-direction: column; gap: 8px; }
.page-fold { border: 1px solid var(--border); border-radius: 12px; overflow: hidden; background: #fafbfc; }
.page-fold[open] { background: #fff; box-shadow: var(--shadow); }
.page-fold[open] .fold-chevron { transform: rotate(180deg); }
.page-fold__sum {
  display: flex; justify-content: space-between; align-items: center; gap: 12px;
  padding: 14px 18px; cursor: pointer; list-style: none; font-weight: 600;
}
.page-fold__sum::-webkit-details-marker { display: none; }
.page-fold__path { font-weight: 800; color: var(--brand-dark); display: block; font-size: 15px; }
.page-fold__url { font-size: 12px; color: #94a3b8; font-weight: 500; word-break: break-all; }
.page-fold__right { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; flex-shrink: 0; }
.page-fold__highlights { display: flex; flex-wrap: wrap; gap: 4px; }
.hl { font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 6px; text-transform: uppercase; letter-spacing: .03em; }
.hl--ok { background: #ecfdf5; color: #166534; }
.hl--warn { background: #fffbeb; color: #92400e; }
.hl--bad { background: #fef2f2; color: #b91c1c; }
.issue-count { font-size: 12px; font-weight: 800; color: #b91c1c; background: #fef2f2; padding: 4px 10px; border-radius: 999px; }
.page-fold__body { padding: 0 18px 18px; border-top: 1px solid var(--border); }
.page-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 14px 0; font-size: 13px; }
@media (max-width: 600px) { .page-stats { grid-template-columns: 1fr; } }
.page-meta-k { font-size: 10px; font-weight: 800; text-transform: uppercase; color: #94a3b8; display: block; margin-bottom: 2px; }
.page-meta-row { margin: 12px 0; font-size: 14px; }
.page-issue { padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; margin-top: 8px; background: #fff; }
.page-issue__top { display: flex; gap: 10px; align-items: center; margin-bottom: 6px; font-size: 14px; }
.page-issue__fix { font-size: 13px; color: var(--brand); }
.muted { color: var(--muted); font-size: 14px; }
.table-scroll { overflow-x: auto; margin: 0 -4px; max-width: 100%; }
.url-link { font-weight: 800; color: var(--brand-dark); }
.url-full { font-size: 11px; color: #94a3b8; word-break: break-all; margin-top: 2px; }
.url-title { font-size: 12px; color: var(--muted); margin-top: 4px; }
.sev-pill { display: inline-flex; padding: 4px 9px; border-radius: 6px; font-size: 10px; font-weight: 800; border: 1px solid; letter-spacing: .03em; }
.tag { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; margin: 2px 3px 2px 0; background: #f1f5f9; border: 1px solid var(--border); }
.tag--ok { background: #ecfdf5; color: #166534; border-color: #86efac; }
.tag--cache { background: #eff6ff; color: #1d4ed8; border-color: #93c5fd; }
.tag--warn { background: #fffbeb; color: #92400e; border-color: #fde047; }
.tag--bad { background: #fef2f2; color: #b91c1c; border-color: #fca5a5; }
table.data { width: 100%; border-collapse: collapse; font-size: 14px; }
table.data th, table.data td { padding: 12px 14px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top; }
table.data th { font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: #94a3b8; background: #f4f7fb; font-weight: 800; }
.grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
@media (max-width: 600px) { .grid-2 { grid-template-columns: 1fr; } }
.stat-box { background: #f4f7fb; border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; }
.stat-k { font-size: 10px; font-weight: 800; text-transform: uppercase; color: #94a3b8; letter-spacing: .05em; }
.stat-v { font-size: 1.1rem; font-weight: 800; margin-top: 4px; }
.seo-check { border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; margin-bottom: 8px; background: #fff; }
.seo-check--pass { border-left: 4px solid #22c55e; }
.seo-check--warn { border-left: 4px solid #eab308; }
.seo-check--fail { border-left: 4px solid #ef4444; }
.seo-grid { display: grid; gap: 8px; }
.seo-badge { font-size: 10px; font-weight: 800; padding: 4px 10px; border-radius: 999px; }
.seo-badge--ok { background: #ecfdf5; color: #166534; border: 1px solid #86efac; }
.seo-badge--warn { background: #fffbeb; color: #92400e; border: 1px solid #fde047; }
.seo-badge--bad { background: #fef2f2; color: #b91c1c; border: 1px solid #fca5a5; }
.metrics-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 24px; }
.metric-card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 18px; text-align: center; box-shadow: var(--shadow); min-width: 0; }
@media (max-width: 640px) {
  .metrics-row { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .metric-card { padding: 14px 10px; }
  .m-val { font-size: 1.25rem; }
}
.m-label { font-size: 10px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: .06em; }
.m-val { font-size: 1.6rem; font-weight: 900; color: var(--brand-dark); }
.m-unit { font-size: .5em; font-weight: 700; color: #94a3b8; }
.findings-board { display: grid; gap: 18px; margin-bottom: 20px; }
.findings-empty { background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 28px; text-align: center; color: #64748b; box-shadow: var(--shadow); }
.findings-cat { background: var(--card); border: 1px solid var(--border); border-radius: 18px; padding: 22px 24px; box-shadow: var(--shadow); }
.findings-cat__head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 16px; padding-bottom: 14px; border-bottom: 1px solid #eef2f7; }
.findings-cat__head h3 { font-size: 1.15rem; font-weight: 900; margin: 0 0 4px; }
.findings-cat__head p { margin: 0; font-size: 13.5px; color: #64748b; max-width: 56ch; }
.findings-cat__count {
  min-width: 42px; height: 42px; border-radius: 12px; background: var(--brand-light); color: var(--brand);
  display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 1.1rem; border: 1px solid #b8d4f0;
}
.findings-cat__grid { display: grid; gap: 12px; }
.finding-card { border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; background: #f8fafc; border-left: 4px solid #94a3b8; }
.finding-card--critical { border-left-color: #b91c1c; background: #fff7f7; }
.finding-card--high { border-left-color: #ea580c; background: #fffaf5; }
.finding-card--medium { border-left-color: #ca8a04; background: #fffdf5; }
.finding-card--low { border-left-color: #1a5fb4; background: #f7fbff; }
.finding-card__top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.finding-card__top h4 { margin: 0; font-size: 1rem; font-weight: 800; }
.finding-sev { display: inline-block; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; padding: 4px 10px; border-radius: 999px; border: 1px solid; }
.finding-card__evidence, .finding-card__fix { margin: 0 0 8px; font-size: 14px; color: #475569; line-height: 1.55; }
.finding-card__fix { margin-bottom: 0; }
.finding-card__evidence span, .finding-card__fix span {
  display: block; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; color: #94a3b8; margin-bottom: 3px;
}
.seo-tool-metrics { display: grid; gap: 10px; }
.seo-tool-metric { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; align-items: baseline; padding: 8px 0; border-bottom: 1px solid #eef2f7; }
.seo-tool-metric:last-child { border-bottom: none; }
.seo-tool-metric__l { font-size: 12px; font-weight: 700; color: #64748b; grid-column: 1; }
.seo-tool-metric strong { font-size: 1.05rem; color: var(--text); grid-column: 2; grid-row: 1 / span 2; align-self: center; }
.seo-tool-metric em { font-style: normal; font-size: 12px; color: #94a3b8; grid-column: 1; }
.seo-score-line { display: flex; align-items: baseline; gap: 6px; margin-bottom: 14px; line-height: 1; }
.seo-score-line__n { font-size: 2.4rem; font-weight: 900; letter-spacing: -.03em; }
.seo-score-line__s { font-size: 1rem; font-weight: 800; opacity: .85; }
.seo-check-lines { display: grid; gap: 8px; }
.seo-check-line {
  display: flex; justify-content: space-between; align-items: center;
  padding: 10px 12px; border-radius: 10px; font-size: 14px; font-weight: 600;
}
.seo-check-line span { color: #475569; }
.seo-check-line strong { font-size: 1.1rem; font-weight: 900; }
.seo-check-line--fail { background: #fef2f2; border: 1px solid #fecaca; }
.seo-check-line--fail strong { color: #b91c1c; }
.seo-check-line--warn { background: #fffbeb; border: 1px solid #fde68a; }
.seo-check-line--warn strong { color: #a16207; }
.seo-check-line--pass { background: #ecfdf5; border: 1px solid #86efac; }
.seo-check-line--pass strong { color: #15803d; }
.cta-band {
  margin-top: 36px; text-align: center; background: var(--card);
  border: 1px solid var(--border); border-radius: 20px; padding: 40px 32px; box-shadow: var(--shadow-lg);
}
.footer { text-align: center; margin-top: 32px; font-size: 13px; color: #94a3b8; }
.fab-scan { position: fixed; right: 20px; bottom: 20px; z-index: 20; box-shadow: var(--shadow-lg); }
.lh-est-banner { background: #fffbeb; border: 1px solid #fde047; border-radius: 10px; padding: 12px 16px; font-size: 13px; color: #92400e; margin-bottom: 16px; }
.report-tabs {
  display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 18px; padding: 10px;
  position: sticky; top: 0; z-index: 15;
  background: rgba(238,242,247,.94); border: 1px solid var(--border); border-radius: 14px;
  box-shadow: var(--shadow); backdrop-filter: blur(8px);
}
.report-tab {
  border: 1px solid var(--border); background: #fff; color: #334155;
  border-radius: 999px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 700;
  cursor: pointer;
}
.report-tab:hover { border-color: #93c5fd; color: var(--brand); }
.report-tab.is-active { background: var(--brand); border-color: var(--brand); color: #fff; }
.report-panel[hidden] { display: none; }
.inner-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 14px; }
.inner-tab {
  border: 1px solid var(--border); background: #fff; color: #334155;
  border-radius: 999px; padding: 7px 12px; font: inherit; font-size: 13px; font-weight: 700;
  cursor: pointer;
}
.inner-tab:hover { border-color: #93c5fd; color: var(--brand); }
.inner-tab.is-active { background: #0f172a; border-color: #0f172a; color: #fff; }
.inner-panel[hidden] { display: none; }
@media print {
  .report-tabs { display: none; }
  .report-panel, .report-panel[hidden] { display: block !important; }
  .inner-tabs { display: none; }
  .inner-panel, .inner-panel[hidden] { display: block !important; }
}
.schema-type-list { display: flex; flex-wrap: wrap; gap: 6px; }
.schema-type-pill { display: inline-block; padding: 5px 11px; border-radius: 8px; font-size: 12px; font-weight: 700; background: #ecfdf5; color: #166534; border: 1px solid #86efac; white-space: nowrap; max-width: 100%; }
.tag--format { white-space: nowrap; font-size: 12px; padding: 5px 12px; }
.tag--link { text-decoration: none; cursor: pointer; }
.tag--link:hover { filter: brightness(.95); }
.td-format, .td-status { vertical-align: top; white-space: nowrap; }
@media (max-width: 640px) {
  .schema-type-pill, .tag--format { white-space: normal; }
  .td-format, .td-status { white-space: normal; }
  .data--schema { min-width: 520px; }
}
.data--schema td { vertical-align: top; }
.schema-block-note { font-size: 11px; color: #94a3b8; margin-top: 6px; }
.schema-viewer { margin-top: 8px; }
.schema-viewer__toggle { font-size: 12px; font-weight: 700; color: var(--brand); cursor: pointer; }
.schema-viewer__body { margin-top: 8px; }
.schema-block { margin-bottom: 8px; border: 1px solid var(--border); border-radius: 10px; padding: 8px 12px; background: #f8fafc; }
.schema-block summary { font-size: 12px; font-weight: 700; cursor: pointer; }
.schema-json { font-size: 11px; line-height: 1.45; background: #0f172a; color: #e2e8f0; padding: 12px; border-radius: 8px; overflow-x: auto; max-height: 220px; margin-top: 8px; white-space: pre-wrap; word-break: break-word; }
.seo-tools-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; margin-top: 16px; }
.seo-tool-card { border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; background: #f8fafc; }
.seo-tool-card__head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; margin-bottom: 10px; }
.seo-tool-card__head h4 { font-size: .92rem; font-weight: 800; margin: 0; }
.seo-tool-stat { font-size: 14px; margin: 0 0 6px; }
.seo-tool-note { font-size: 12px; color: #64748b; margin: 8px 0 0; }
.page-fold:target { outline: 2px solid var(--brand); outline-offset: 4px; border-radius: 12px; }
.robots-board { padding: 22px 22px 20px; margin-bottom: 24px; }
.robots-board__head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 16px; }
.robots-board__file { font-size: 13px; font-weight: 800; }
.robots-board__file a { color: var(--brand-dark); word-break: break-all; }
.robots-board__lead { margin: 6px 0 0; font-size: 14px; color: var(--muted); max-width: 62ch; }
.robots-meters { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
@media (max-width: 640px) { .robots-meters { grid-template-columns: 1fr; } }
.robots-meter { background: #f4f7fb; border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
.robots-meter__k { font-size: 12px; font-weight: 800; color: #64748b; }
.robots-meter__n { font-size: 2rem; font-weight: 900; letter-spacing: -.03em; line-height: 1.1; margin-top: 4px; }
.robots-meter__n span { font-size: .9rem; font-weight: 800; color: #94a3b8; margin-left: 2px; }
.robots-meter__h { margin-top: 6px; font-size: 13px; color: var(--muted); }
.robots-note { margin: 0 0 8px; font-size: 13px; color: #475569; background: #f8fafc; border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; }
.robots-lane { margin-top: 16px; }
.robots-lane__head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; margin-bottom: 10px; }
.robots-lane__title { font-size: 14px; font-weight: 800; color: var(--brand-dark); }
.robots-lane__blurb { margin: 2px 0 0; font-size: 13px; color: var(--muted); max-width: 62ch; }
.robots-bots { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 8px; }
.robots-bot { border: 1px solid var(--border); border-radius: 12px; padding: 10px 12px; background: #fff; min-height: 92px; }
.robots-bot--open { border-color: #bbf7d0; background: #f7fdf9; }
.robots-bot--shut { border-color: #fecaca; background: #fff8f8; }
.robots-bot__top { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.robots-bot__top strong { font-size: 13px; }
.robots-bot__state { font-size: 11px; font-weight: 800; color: #166534; }
.robots-bot--shut .robots-bot__state { color: #b91c1c; }
.robots-bot__note { margin-top: 4px; font-size: 12px; color: #64748b; }
.robots-bot__rule { margin-top: 6px; font-size: 11px; color: #475569; line-height: 1.4; word-break: break-word; }
.robots-split { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 18px; }
@media (max-width: 720px) { .robots-split { grid-template-columns: 1fr; } }
.robots-sitemaps, .robots-risks { margin: 8px 0 0; padding-left: 18px; }
.robots-sitemaps li, .robots-risks li { margin: 0 0 6px; font-size: 13px; word-break: break-all; }
.robots-risks li span { display: block; color: var(--muted); }
.robots-raw { margin-top: 16px; }
.robots-raw summary { cursor: pointer; font-size: 13px; font-weight: 800; color: var(--brand); }
.robots-file { margin-top: 8px; font-family: ui-monospace, Consolas, monospace; font-size: 12px; line-height: 1.45; background: #0f172a; color: #e2e8f0; padding: 12px; border-radius: 10px; overflow: auto; max-height: 280px; white-space: pre-wrap; word-break: break-word; }
.forms-board { padding: 22px; margin-bottom: 24px; }
.forms-board__head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 16px; flex-wrap: wrap; }
.forms-board__lead { margin: 0; font-size: 14px; color: var(--muted); max-width: 64ch; }
.form-grid { display: grid; gap: 10px; margin-top: 14px; }
.form-card { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; background: #fff; }
.form-card--ok { border-color: #bbf7d0; background: #f7fdf9; }
.form-card--bad { border-color: #fecaca; background: #fff8f8; }
.form-card__top { display: flex; justify-content: space-between; gap: 10px; font-size: 13px; }
.form-card__top span { font-weight: 800; color: #166534; }
.form-card--bad .form-card__top span { color: #b91c1c; }
.form-card__url, .form-card__action { margin-top: 4px; font-size: 12px; word-break: break-all; }
.form-card__meta { margin-top: 4px; font-size: 12px; color: #64748b; }
`;
