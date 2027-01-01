export default `
#earth-controls{--surface:rgba(18,25,30,.96);--line:#ffffff18;--muted:#9cabb3;--accent:#c0e6ce;position:absolute;inset:0;z-index:50;pointer-events:none;color:#edf2f4;font:13px/1.45 system-ui,sans-serif}
#earth-controls *{box-sizing:border-box}
#earth-controls button,#earth-controls select,#earth-controls input{font:inherit}
#earth-controls button,#earth-controls select{color:inherit;border:1px solid var(--line);background:#ffffff06;cursor:pointer;border-radius:8px;min-height:40px}
#earth-controls button{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:8px 12px}
#earth-controls button:hover,#earth-controls select:hover{background:#ffffff12}
#earth-controls button:focus-visible,#earth-controls select:focus-visible,#earth-controls input:focus-visible,#earth-controls summary:focus-visible,#earth-credits summary:focus-visible{outline:2px solid #c0e6ce;outline-offset:3px}
#earth-controls svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
#earth-controls [hidden]{display:none!important}
#earth-controls .earth-bar{pointer-events:auto;position:absolute;top:16px;left:16px;display:flex;align-items:center;padding:5px;gap:4px;background:var(--surface);border:1px solid var(--line);border-radius:12px;box-shadow:0 4px 20px #0003}
#earth-controls .earth-bar button{border-color:transparent}
#earth-controls .earth-home{border-right:1px solid var(--line)!important;border-radius:7px 0 0 7px;font-weight:650;letter-spacing:.02em;padding-right:16px}
#earth-controls .earth-bar button[aria-expanded=true]{background:#c0e6ce1b;color:var(--accent)}
#earth-controls .earth-drawer{pointer-events:auto;position:absolute;top:78px;left:16px;width:304px;max-height:calc(100% - 112px);overflow:auto;overscroll-behavior:contain;background:var(--surface);border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 28px #0003;scrollbar-width:thin;scrollbar-color:#52616a transparent}
#earth-controls .earth-heading{display:flex;align-items:center;justify-content:space-between;padding:14px 18px 10px}
#earth-controls h2{font-size:15px;font-weight:600;margin:0}
#earth-controls .earth-heading button{min-height:32px;width:32px;padding:6px;border:0}
#earth-controls section{padding:16px 18px;border-top:1px solid var(--line)}
#earth-controls h3{margin:0 0 12px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:600}
#earth-controls .earth-destinations{display:grid;grid-template-columns:1fr 1fr;gap:8px}
#earth-controls .earth-destination:last-child{grid-column:1/-1;min-height:64px}
#earth-controls select:disabled,#earth-controls button:disabled{opacity:.45;cursor:default}
#earth-controls .earth-profile{color:var(--accent);margin-bottom:12px}
#earth-controls .earth-advanced{border-top:1px solid var(--line);margin-top:16px}
#earth-controls .earth-advanced summary{cursor:pointer;padding:12px 0;color:var(--accent)}
#earth-controls .earth-advanced h3{margin-top:16px}
#earth-controls .earth-destination{min-height:70px;display:flex;align-items:flex-start;flex-direction:column;gap:3px;text-align:left;padding:12px}
#earth-controls small{font-size:11px;color:var(--muted);font-weight:400}
#earth-controls label{display:block;color:var(--muted);font-size:12px;margin-bottom:6px}
#earth-controls select{display:block;width:100%;padding:8px 10px;background-color:#202a31;color:#edf2f4}
#earth-controls .earth-field+.earth-field{margin-top:12px}
#earth-controls .earth-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
#earth-controls .earth-calibrate{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
#earth-controls .earth-calibrate button{padding:6px 8px;font-size:12px}
#earth-controls .earth-calibrate small{margin:2px 0}
#earth-controls.earth-picking>:not(.earth-matching,.earth-photo){visibility:hidden}
#earth-controls .earth-matching{position:absolute;inset:0;pointer-events:auto;cursor:crosshair;z-index:5;touch-action:none}
#earth-controls .earth-matching>div{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;background:var(--surface);border-radius:12px;padding:8px;width:max-content;max-width:96%;cursor:auto}
#earth-controls .earth-matching small{width:100%;text-align:center;color:var(--accent);font-size:13px}
#earth-controls .earth-matching select{width:auto;max-width:100%}
#earth-controls .earth-matching button:disabled{opacity:.45;cursor:default}
#earth-controls .earth-matching i{position:absolute;transform:translate(-50%,-50%);border-radius:50%;background:#152321;color:var(--accent);border:1px solid currentColor;width:20px;height:20px;text-align:center;pointer-events:none}
#earth-controls:has(.earth-epic[open])>:not(.earth-epic),body:has(.earth-epic[open]) #earth-navigation{visibility:hidden}
#earth-controls .earth-epic{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;padding:0;border:none;background:transparent;color:inherit;pointer-events:auto;overflow:hidden}
.earth-epic::backdrop{background:transparent}
.earth-epic .epic-photo{position:absolute;inset:0;display:grid;place-items:center;clip-path:inset(0 calc(100% - var(--split)) 0 0);background:black}
.earth-epic:has(input:disabled) .epic-divider,.earth-epic:has(img[hidden]) .epic-photo{display:none}
.earth-epic .registered{position:absolute;left:50%;top:50%;transform-origin:0 0;max-width:none}
.earth-epic .balloon{width:100%;height:100%;object-fit:cover}
.earth-epic .original{width:100%;height:100%;position:absolute;object-fit:contain;padding:55px 0 130px}
#earth-controls .earth-epic select{min-width:0;max-width:228px}
.earth-epic .credit{margin-left:8px}
.earth-epic .epic-divider{position:absolute;left:var(--split);top:50%;transform:translate(-50%,-50%);display:grid;place-items:center;width:36px;height:36px;background:var(--surface);border-radius:50%;border:1px solid var(--accent);font-size:20px}
.earth-epic .epic-divider::before,.earth-epic .epic-divider::after{content:"";position:absolute;bottom:100%;width:1px;height:50vh;background:#fff;box-shadow:0 0 4px #000}
.earth-epic .epic-divider::after{top:100%}
.earth-epic:has(input:focus-visible) .epic-divider{outline:3px solid var(--accent)}
#earth-controls .earth-epic input[type=range]{position:absolute;inset:0;height:100%;margin:0;opacity:0;cursor:ew-resize;touch-action:none}
.earth-epic header{position:absolute;top:14px;left:14px;right:14px;display:flex;justify-content:space-between;pointer-events:none}
.earth-epic header span,.earth-epic footer{border:1px solid var(--line);background:var(--surface);border-radius:12px;padding:7px 12px}
.earth-epic footer{position:absolute;bottom:30px;left:50%;transform:translateX(-50%);width:max-content;max-width:96%;text-align:center}
.earth-epic footer div{display:flex;gap:8px;margin-bottom:4px}
.earth-epic a{color:var(--accent);font-size:12px}
.earth-epic small{display:block}
@media(min-aspect-ratio:3/2){.earth-epic footer{left:12px;transform:none;bottom:10px}}
#earth-controls .earth-photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none}
#earth-panel-camera small{display:block;margin-top:10px}
#earth-panel-camera .earth-camera-value{margin:10px 0 0}
#earth-panel-camera input{max-width:100%}
#earth-panel-camera input[type=number]{width:92px;padding:7px;border:1px solid var(--line);border-radius:6px;background:#202a31;color:#edf2f4}
#earth-panel-camera input::file-selector-button{background:#263339;border:1px solid var(--line);padding:7px 10px;border-radius:6px;color:inherit;cursor:pointer}
#earth-panel-camera input:invalid{border-color:#f29d89}
@media(max-width:650px){#earth-controls .earth-bar button[aria-controls] span{display:none}#earth-controls .earth-bar button[aria-controls]{padding:7px}}
#earth-controls .earth-switch-row+.earth-switch-row{margin-top:12px}
#earth-controls .earth-switch{padding:0;min-height:28px;height:28px;width:46px;border-radius:20px;position:relative;background:#4b555c;border:0;flex-shrink:0}
#earth-controls .earth-switch::after{content:'';width:20px;height:20px;position:absolute;left:4px;top:4px;border-radius:50%;background:#e7edef;transition:transform .15s}
#earth-controls .earth-switch[aria-pressed=true]{background:#83b696}
#earth-controls .earth-switch[aria-pressed=true]::after{transform:translateX(18px);background:#122c1b}
#earth-controls .earth-switch-row span{display:flex;flex-direction:column}
#earth-controls .earth-sun-actions{display:flex;gap:6px;margin-top:12px}
#earth-controls .earth-sun-actions button{flex:1}
#earth-controls output{font-variant-numeric:tabular-nums;color:#edf2f4;font-size:15px}
#earth-controls input[type=range]{width:100%;margin:10px 0 0;accent-color:#c0e6ce;cursor:pointer;min-height:28px}
#earth-controls .earth-help{padding:12px 18px;color:var(--muted);font-size:11px;border-top:1px solid var(--line)}
#earth-controls .earth-fullscreen{position:absolute;right:16px;top:16px;pointer-events:auto;background:var(--surface);width:46px;height:46px;box-shadow:0 4px 20px #0003}
#earth-controls .earth-status{position:absolute;bottom:28px;left:16px;max-width:280px;background:var(--surface);padding:10px 14px;border-radius:8px;pointer-events:auto}
#earth-navigation{position:absolute!important;top:auto!important;bottom:40px!important;right:16px!important;height:auto!important;width:44px!important;pointer-events:none}
#earth-navigation .harp-gl_v-align{display:none!important}
#earth-navigation .harp-gl_v-aligned{display:flex!important;flex-direction:column;gap:0;vertical-align:initial!important}
#earth-navigation .harp-gl_controls-button{margin:0!important;width:44px!important;height:44px!important;line-height:44px!important;border:1px solid #ffffff18!important;border-radius:0!important;background:rgba(18,25,30,.96)!important;box-shadow:none!important;font:600 18px system-ui!important;color:#edf2f4!important;pointer-events:auto}
#earth-navigation .harp-gl_controls-button:hover{background:#34434c!important}
#earth-navigation .harp-gl_controls-button:focus-visible{outline:2px solid #c0e6ce;outline-offset:2px;z-index:1}
#earth-navigation .harp-gl_controls-button:first-child{border-radius:10px 10px 0 0!important}
#earth-navigation .harp-gl_controls-button:last-child{border-radius:0 0 10px 10px!important;font-size:12px!important}
#earth-credits{position:absolute;bottom:4px;right:8px;z-index:51;max-width:min(340px,calc(100% - 16px));background:#12191ee8;color:#aab7bf;font:10px/1.5 system-ui;padding:3px 7px;border-radius:4px}
#earth-credits summary{cursor:pointer;list-style:none}#earth-credits a{color:#c0e6ce}#earth-credits[open]{padding:10px 12px}#earth-credits[open] summary{margin-bottom:8px}
@media(max-width:480px){#earth-controls .earth-bar{top:10px;left:10px;gap:0}#earth-controls .earth-bar button{padding:8px 10px}#earth-controls .earth-home span{display:none}#earth-controls .earth-fullscreen{top:10px;right:10px;width:42px;height:46px}#earth-controls .earth-drawer{top:72px;left:10px;width:min(304px,calc(100% - 72px));max-height:calc(100% - 104px)}#earth-navigation{right:10px!important}#earth-controls section{padding:14px}#earth-controls .earth-heading{padding:12px 14px 8px}}

#earth-controls .earth-compare{position:absolute;top:12px;left:10px;max-width:calc(100% - 74px);display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 9px;background:var(--surface);border-radius:10px;pointer-events:auto;z-index:2}
#earth-controls .earth-compare label{margin:0}
#earth-controls .earth-compare select{width:auto;min-width:0;max-width:100%;flex:1}
#earth-controls .earth-compare a{color:var(--accent);font-size:12px}
#earth-controls .earth-compare-surface{position:absolute;inset:0;pointer-events:auto;background:#172027;z-index:1}
#earth-controls .earth-compare-surface img,#earth-controls .earth-compare-live{width:100%;height:100%;object-fit:contain;display:block}
#earth-controls .earth-reference-credit,#earth-controls .earth-compare-message:not(:empty){position:absolute;bottom:6px;left:8px;color:white;background:#192126;padding:3px 7px}
#earth-controls .earth-fullscreen{z-index:3}
body:has(.earth-show-reference) #earth-credits,body:has(.earth-show-reference) #earth-navigation{display:none}
@media(max-width:550px){#earth-controls .earth-bar button{gap:3px;padding:6px}#earth-controls .earth-home span{display:none}#earth-controls .earth-compare select{max-width:calc(100% - 42px)}}
@media(prefers-reduced-motion:reduce){#earth-controls .earth-switch::after{transition:none}}
`;
