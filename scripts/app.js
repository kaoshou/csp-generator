/* All imported policy data is rendered as escaped text, never executable markup. */
(() => {
  'use strict';
  const C = window.CSPCore, catalog = window.CSPCatalog, G = window.CSPGuidance;
  const $ = id => document.getElementById(id);
  const escape = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const owns = (obj, key) => Object.hasOwn(obj, key);
  const storageKey = 'csp-workbench-project-v1';
  let project = C.createProject(), history = [], future = [], baseline = null;
  let group = '全部', candidate = null, scenarioId = null, hash = '', toastTimer;
  let lastEdit = { key: null, time: 0 }, hasSimulated = false;
  let selectedRecipe = null, recipeProposal = null;

  function toast(message) {
    $('toast').textContent = message;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
  }
  function commit(change, key) {
    const next = C.clone(project);
    change(next);
    C.updateRollout(project, next);
    replaceProject(next, key);
  }
  function replaceProject(next, key) {
    if (JSON.stringify(next) === JSON.stringify(project)) return;
    const now = Date.now();
    if (!key || lastEdit.key !== key || now - lastEdit.time > 900) {
      history.push(C.clone(project));
      if (history.length > 80) history.shift();
    }
    lastEdit = { key, time: now };
    future = [];
    project = next;
    renderDerived();
  }
  function syncField(id, value) { if (document.activeElement !== $(id)) $(id).value = value; }
  function renderDerived() {
    syncField('project-name', project.name);
    syncField('project-origin', project.origin);
    syncField('reporting-endpoint', project.reportingEndpoint);
    const observing = project.mode === 'report-only';
    $('mode-help').textContent = observing ? '記錄違規，不強制封鎖資源。' : '瀏覽器會強制限制違規資源，請先完成相容性測試。';
    document.querySelectorAll('[data-mode]').forEach(button => {
      const selected = button.dataset.mode === project.mode;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    $('output-mode').textContent = observing ? 'REPORT-ONLY' : 'ENFORCE';
    $('output-mode').className = 'badge ' + (observing ? 'observing' : 'enforcing');
    $('undo').disabled = !history.length;
    $('redo').disabled = !future.length;
    $('rule-count').textContent = Object.keys(project.directives).length + ' 已啟用';
    $('sim-origin').textContent = project.origin;
    $('sim-mode').textContent = observing ? '觀察模式' : '強制模式';
    $('session-rule-count').textContent = Object.keys(project.directives).length + ' 項';
    $('session-mode').textContent = observing ? 'Report-Only' : 'Enforce';
    const errorCount = C.validate(project).filter(issue => issue.level === 'error').length;
    $('session-checks').textContent = errorCount ? `${errorCount} 項錯誤待修正` : '未發現語法錯誤';
    $('session-checks').classList.toggle('status-error', errorCount > 0);
    renderOutput();
    renderDiagnostics();
    updateCards();
    renderChanges();
    renderGuidance();
    renderRollout();
    if (hasSimulated) simulate();
  }
  function outputFormat() {
    const format = $('output-format').value;
    return format === 'iis' ? $('iis-scope').value : format;
  }
  function iisNote(fragment) {
    const placement = fragment
      ? '備份後，將片段合併到現有 customHeaders。同名項目只保留一組 remove / add。'
      : '完整檔供新站或驗收比對。已有 web.config 請改選合併片段，避免覆蓋其他設定。';
    const policy = project.mode === 'report-only'
      ? '取代繼承的 Report-Only。既有強制政策仍會封鎖資源。'
      : '取代繼承的強制政策。原有 Report-Only 仍會並存。';
    const group = project.directives['report-to']?.[0];
    let reporting = '';
    if (group && project.reportingEndpoint) reporting = `將覆寫整個 Reporting-Endpoints。除 ${group} 外的群組需手動合併。`;
    else if (group) reporting = `未匯出 Reporting-Endpoints。請確認回應已有 ${group} 群組，或補上 HTTPS 端點。`;
    else if (project.reportingEndpoint) reporting = '尚未啟用 report-to，已填寫的回報端點不會匯出。';
    else if (!project.directives['report-uri'] && project.mode === 'report-only') reporting = '未指定回報位置，請在瀏覽器 Console 檢查違規。';
    return [placement, policy, reporting].filter(Boolean).join('\n');
  }
  function renderOutput() {
    const format = outputFormat();
    const iis = $('output-format').value === 'iis';
    $('iis-options').hidden = $('iis-guide').hidden = !iis;
    let valid = true, content;
    try { content = C.exportConfig(project, format); }
    catch (error) { valid = false; content = error.message; }
    $('policy-output').value = content;
    $('policy-output').classList.toggle('invalid', !valid);
    $('copy-output').disabled = !valid;
    $('download-output').disabled = !valid;
    $('open-response').hidden = !valid || !(iis || format === 'header');
    const notes = {
      header: '設定在網頁文件的 HTTP 回應；不要只加到 JS 或 CSS 檔案。',
      raw: '純政策值不包含模式與回報端點標頭；請確認部署時使用正確的標頭名稱。',
      nginx: '先備份設定並執行 nginx -t；確認 server/location 的標頭繼承與實際回應。',
      apache: '需 mod_headers。先檢查語法，再確認 CDN/Proxy 沒有加上另一份政策。',
      meta: 'meta 功能有限，僅影響它之後載入的內容。優先使用 HTTP 標頭。',
      json: '保存政策、模式、網站來源、回報端點、上線檢查與流程實測紀錄。可保留未修正的草稿。'
    };
    $('output-note').textContent = !valid ? '目前無法匯出此格式。仍可用「儲存專案」保留草稿，修正後再部署。'
      : iis ? iisNote(format === 'iis-fragment') : notes[format];
  }
  function compareResponse() {
    const result = $('response-result');
    result.replaceChildren();
    let rows;
    try { rows = C.compareResponseHeaders(project, $('response-text').value); }
    catch (error) { result.textContent = error.message; return; }
    for (const { name, status } of rows) {
      const messages = {
        match: '與草稿一致',
        missing: '未貼入此標頭。請核對最終文件回應與政策模式。',
        different: '值不同。請比對空白、順序與實際內容，確認代理是否改寫標頭。',
        multiple: '偵測到多份設定。請分別檢查父層、應用程式與代理送出的標頭。',
        extra: name === 'Content-Security-Policy' ? '另有強制政策，仍可能封鎖資源。'
          : name === 'Reporting-Endpoints' ? '草稿未設定此標頭。請確認回報群組與端點。' : '另有觀察政策，請確認是否仍需保留。'
      };
      const row = document.createElement('div');
      row.className = status === 'match' ? 'matched' : 'review';
      const label = document.createElement('code');
      label.textContent = name;
      row.append(label, messages[status]);
      result.append(row);
    }
  }
  function renderDiagnostics() {
    const order = { error: 0, warning: 1, info: 2 };
    const issues = C.validate(project).sort((a, b) => order[a.level] - order[b.level]);
    const errors = issues.filter(i => i.level === 'error').length;
    const warnings = issues.filter(i => i.level === 'warning').length;
    $('diagnostics-count').textContent = errors ? `${errors} 項錯誤` : warnings ? `${warnings} 項提醒` : '已檢查';
    $('diagnostics-summary').textContent = errors ? '先修正錯誤，再匯出可部署設定。草稿仍可保存。' : warnings ? '可繼續編輯；請確認下列提醒符合你的使用需求。' : '未發現內建規則可辨識的錯誤；仍需在網站實測。';
    $('diagnostics').innerHTML = issues.map(i => `<div class="issue ${i.level}"><span class="issue-dot" aria-hidden="true"></span><div><strong>${escape({ error: '錯誤', warning: '提醒', info: '說明' }[i.level])} · ${escape(i.directive)}</strong><p>${escape(i.message)}</p></div></div>`).join('');
  }
  function allDefinitions() {
    return [...catalog.directives, ...Object.keys(project.directives).filter(name => !catalog.byName[name]).map(name => ({ name, title: '匯入的額外指令', group: '其他', purpose: '原政策的額外指令已完整保留。', impact: '瀏覽器可能忽略不支援的指令；不要依賴未確認的行為提供保護。', use: '查閱對應規格與目標瀏覽器支援，確認後再調整。', options: [], kind: 'unknown' }))];
  }
  function renderRules(initial = false) {
    const opened = new Set([...document.querySelectorAll('.rule-card[open]')].map(card => card.dataset.rule));
    if (initial) opened.add('default-src');
    $('directives').innerHTML = allDefinitions().map((d, i) => {
      const enabled = owns(project.directives, d.name), values = project.directives[d.name] || [];
      const inputLabel = d.kind === 'group' ? '回報群組名稱' : d.kind === 'sandbox' ? '允許的沙箱權限' : '來源或參數';
      return `<details class="rule-card${enabled ? ' enabled' : ''}" data-rule="${escape(d.name)}" ${opened.has(d.name) ? 'open' : ''}>
        <summary><span class="rule-symbol" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span><span class="rule-name"><strong>${escape(d.name)}</strong><span>${escape(d.title)}</span></span><span class="rule-brief"></span><span class="rule-state"></span><span class="chevron" aria-hidden="true">⌄</span></summary>
        <div class="rule-body"><p class="rule-purpose">${escape(d.purpose)}</p><div class="rule-insights"><div><strong>可能影響</strong><p>${escape(d.impact)}</p></div><div><strong>適合情境與做法</strong><p>${escape(d.use)}</p></div></div>
        <label class="check-label rule-enable"><input type="checkbox" data-enable="${escape(d.name)}" ${enabled ? 'checked' : ''}> 啟用 ${escape(d.name)} ${d.kind === 'flag' ? '（無參數）' : ''}</label>
        ${d.kind !== 'flag' ? `<label class="rule-values-label" for="values-${escape(d.name)}">${inputLabel}<span>空白或換行分隔 · 輸入即更新</span></label><textarea id="values-${escape(d.name)}" class="rule-values" data-values="${escape(d.name)}" rows="2" spellcheck="false" ${!enabled ? 'disabled' : ''} placeholder="${d.kind === 'sandbox' ? '留空代表啟用完整沙箱' : d.kind === 'group' ? 'csp' : "例如 'self' https://cdn.your-domain.com"}">${escape(values.join(' '))}</textarea><div class="quick-sources">${d.options.map(v => `<button class="source-button${v.includes('unsafe') ? ' risky' : ''}" data-source="${escape(v)}" data-dir="${escape(d.name)}" title="切換 ${escape(v)}">${escape(v)}</button>`).join('')}</div>` : ''}
        <div class="rule-feedback" id="feedback-${escape(d.name)}"></div><p class="rule-fallback" data-fallback="${escape(d.name)}"></p><a class="small-note" href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/${encodeURIComponent(d.name)}" target="_blank" rel="noopener noreferrer">查閱指令文件 ↗</a></div></details>`;
    }).join('');
    updateCards();
  }
  function updateCards() {
    const search = $('rule-search').value.trim().toLowerCase();
    const definitions = allDefinitions();
    const errors = C.validate(project).filter(issue => issue.level === 'error');
    let visible = 0;
    document.querySelectorAll('.rule-card').forEach(card => {
      const name = card.dataset.rule, d = definitions.find(def => def.name === name);
      // A replacement/undo can remove an imported unknown directive before the
      // next full rule render. Do not read metadata from that obsolete card.
      if (!d) { card.hidden = true; return; }
      const enabled = owns(project.directives, name), values = project.directives[name] || [];
      const match = (group === '全部' || d.group === group) && (!$('enabled-only').checked || enabled) && `${name} ${d.title} ${d.purpose} ${d.impact} ${d.use} ${values.join(' ')}`.toLowerCase().includes(search);
      card.hidden = !match;
      if (match) visible++;
      card.classList.toggle('enabled', enabled);
      card.querySelector('.rule-state').textContent = enabled ? '已啟用' : '未設定';
      card.querySelector('.rule-brief').textContent = enabled ? values.join(' ') || '（無參數）' : '';
      const checkbox = card.querySelector('[data-enable]');
      checkbox.checked = enabled;
      const textarea = card.querySelector('textarea');
      const ruleErrors = errors.filter(issue => issue.directive === name);
      card.querySelector('.rule-feedback').textContent = ruleErrors.map(issue => issue.message).join(' ');
      if (textarea) { textarea.disabled = !enabled; textarea.setAttribute('aria-invalid', String(ruleErrors.length > 0)); textarea.setAttribute('aria-describedby', 'feedback-' + name); if (document.activeElement !== textarea) textarea.value = values.join(' '); }
      card.querySelectorAll('[data-source]').forEach(button => { const selected = enabled && values.includes(button.dataset.source); button.classList.toggle('selected', selected); button.setAttribute('aria-pressed', String(selected)); });
      const fallback = card.querySelector('[data-fallback]');
      if (d.kind === 'sources') {
        const effective = C.effectiveDirective(project.directives, name);
        fallback.textContent = effective.name ? `目前有效規則：${effective.name} ${effective.values.join(' ') || '（空清單，封鎖）'}${effective.name !== name ? ' · 由回退規則提供' : ''}` : '目前未設定；沒有來源限制。此項不一定會繼承 default-src。';
      } else fallback.textContent = enabled ? '已包含在政策輸出中。' : '未包含在政策輸出中。';
    });
    $('no-rules').hidden = visible > 0;
  }
  function renderChanges() {
    $('changes-panel').hidden = !baseline;
    if (!baseline) return;
    const changes = [];
    for (const name of new Set([...Object.keys(baseline), ...Object.keys(project.directives)])) {
      const before = baseline[name], after = project.directives[name];
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      if (before) changes.push(`− ${name}${before.length ? ' ' + before.join(' ') : ''};`);
      if (after) changes.push(`+ ${name}${after.length ? ' ' + after.join(' ') : ''};`);
    }
    $('policy-changes').textContent = changes.join('\n') || '規則尚無變更。模式與回報端點請另外確認。';
  }
  const flowStatusLabels = { pending: '待測', pass: '通過', fail: '失敗', retest: '需重測' };
  function initRollout() {
    for (const { id, title, rules } of C.rolloutFlows) {
      const label = document.createElement('label');
      label.textContent = title;
      const select = document.createElement('select');
      select.dataset.rolloutFlow = id;
      for (const [value, caption] of Object.entries(flowStatusLabels)) {
        const option = new Option(caption, value);
        option.disabled = value === 'retest';
        select.add(option);
      }
      label.append(select);
      const note = document.createElement('small');
      note.id = 'rollout-note-' + id;
      select.setAttribute('aria-describedby', note.id);
      const item = document.createElement('div');
      item.append(label, note);
      $('rollout-flows').append(item);
      if (rules) {
        const li = document.createElement('li');
        li.textContent = title + ' · ' + rules.join('、');
        $('rollout-dependencies').append(li);
      }
    }
  }
  function renderRollout() {
    const { revision, checks, flows } = project.rollout;
    const observing = project.mode === 'report-only';
    const checkValues = Object.values(checks);
    $('rollout-mode').textContent = observing ? 'Report-Only' : 'Enforce';
    $('rollout-checked').textContent = checkValues.filter(Boolean).length + ' / ' + checkValues.length;
    $('rollout-revision').textContent = '政策第 ' + revision + ' 版';
    for (const input of document.querySelectorAll('[data-rollout-check]')) input.checked = checks[input.dataset.rolloutCheck];
    const counts = { pending: 0, pass: 0, fail: 0, retest: 0 };
    const first = {};
    for (const { id, title } of C.rolloutFlows) {
      const { status, testedRevision, needsRetest } = flows[id];
      const display = needsRetest ? 'retest' : status;
      counts[display]++;
      first[display] ??= title;
      $('rollout-flows').querySelector(`[data-rollout-flow="${id}"]`).value = display;
      $('rollout-note-' + id).textContent = testedRevision === null ? ''
        : '第 ' + testedRevision + ' 版實測' + flowStatusLabels[status] + (needsRetest ? '，請重新測試並選擇結果。' : '');
    }
    for (const [status, count] of Object.entries(counts)) {
      const metric = $('rollout-' + status);
      metric.textContent = count;
      metric.classList.toggle('has-items', count > 0);
    }
    let next;
    if (counts.fail) next = `先排查「${first.fail}」失敗的原因，修正後再實測。`;
    else if (counts.retest) next = (checks.response ? '' : '先核對新版回應標頭，再') + `重測「${first.retest}」並更新結果。`;
    else if (!checks.backup) next = '備份伺服器或 CDN 原有設定，確認如何回復。';
    else if (!checks.response) next = observing
      ? '核對網頁文件的 Report-Only 回應標頭，並確認能查看違規紀錄。'
      : '在測試環境核對強制模式的回應標頭，並檢查實際封鎖情形。';
    else if (counts.pending) next = '實測適用的待測流程，逐項記錄結果。';
    else if (!checks.journeys) next = '確認各種使用者角色與瀏覽器都已完成實測。';
    else if (!checks.monitoring) next = '指定監控與回復設定的負責人。';
    else next = observing
      ? '紀錄已填完。請在測試環境另行驗證強制模式的封鎖效果。'
      : '紀錄已填完。請人工複核實際回應、監控資料與回復方案，再決定是否擴大部署。';
    $('rollout-next').textContent = next;
  }
  function showView(view, focus = false) {
    if (!['editor', 'guidance', 'simulator', 'rollout', 'learn'].includes(view)) view = 'editor';
    document.querySelectorAll('.view').forEach(section => { section.hidden = section.id !== 'view-' + view; });
    document.querySelectorAll('[data-view]').forEach(button => { const active = button.dataset.view === view; button.classList.toggle('active', active); if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
    if (location.hash !== '#' + view) window.history.replaceState(null, '', '#' + view);
    if (focus) document.querySelector('.workspace-nav').scrollIntoView({ block: 'start' });
    if (view === 'simulator') { $('sim-origin').textContent = project.origin; }
  }
  function chooseScenario(id) {
    const scenario = catalog.scenarios.find(s => s.id === id);
    if (!scenario) return;
    scenarioId = id;
    $('scenario-title').textContent = scenario.name;
    $('scenario-description').textContent = scenario.description;
    $('scenario-impact').textContent = scenario.impact;
    $('scenario-policy').textContent = C.serializePolicy(scenario.directives);
    $('scenario-dialog').showModal();
  }
  function renderGuidance() {
    const labels = { configured: '草稿已設定', review: '需評估', missing: '尚未明列', verify: '待驗證回應' };
    $('assessment-mode').textContent = project.mode === 'report-only' ? 'REPORT-ONLY 草稿' : 'ENFORCE 草稿';
    $('baseline-assessment').innerHTML = G.assessBaseline(project).map(row => {
      const findings = row.details.map(detail => {
        const name = escape(detail.directive);
        const affected = (detail.targets || []).filter(target => target !== detail.directive);
        const rule = detail.rule ? `<a href="https://www.zaproxy.org/docs/alerts/${detail.rule}/" target="_blank" rel="noopener noreferrer">相關 ZAP ${detail.rule} ↗</a>` : '工作台檢查';
        const edit = catalog.byName[detail.directive] || owns(project.directives, detail.directive);
        return `<li><code>${name} · ${escape(detail.value)}</code>${affected.length ? `<p>提供回退規則給 ${escape(affected.join('、'))}</p>` : ''}<div>${rule}
          ${edit ? `<button class="text-button" data-edit-finding="${name}">前往編輯</button>` : ''}
          ${catalog.byName[detail.directive]?.kind === 'sources' ? `<button class="text-button" data-preview-finding="${name}">預覽修改影響</button>` : ''}</div></li>`;
      }).join('');
      const delivery = row.id === 'delivery' ? `<code>${project.mode === 'report-only' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy'}</code>
        ${project.mode === 'report-only' ? '<a href="https://www.zaproxy.org/docs/alerts/10038-3/" target="_blank" rel="noopener noreferrer">相關 ZAP 10038-3 ↗</a>' : ''}
        <button class="text-button" data-go="rollout">查看上線驗證</button>` : '';
      return `<article class="assessment-row"><span class="assessment-symbol ${row.status}" aria-hidden="true">${row.status === 'configured' ? '✓' : row.status === 'missing' ? '−' : '!'}</span><div><strong>${escape(row.title)}</strong><p>${escape(row.message)}</p>${findings ? '<ul class="finding-list">' + findings + '</ul>' : ''}<a href="${escape(row.reference)}" target="_blank" rel="noopener noreferrer">檢查依據 ↗</a> ${delivery}</div><span class="assessment-status ${row.status}">${labels[row.status]}</span></article>`;
    }).join('');
  }
  let findingName;
  function previewFinding() {
    const next = C.clone(project);
    const values = $('finding-input').value.trim().split(/\s+/).filter(Boolean);
    next.directives[findingName] = values;
    const previous = C.effectiveDirective(project.directives, findingName).values || [];
    const removed = previous.filter(value => !values.includes(value));
    const added = values.filter(value => !previous.includes(value));
    const affected = catalog.directives.filter(d => d.kind === 'sources' &&
      C.effectiveDirective(next.directives, d.name).name === findingName).map(d => d.name);
    const errors = C.validate(next).filter(issue => issue.directive === findingName && issue.level === 'error');
    $('finding-after').textContent = C.serializePolicy({ [findingName]: values });
    $('finding-impact').textContent = errors.length ? errors.map(issue => issue.message).join(' ') :
      [removed.length ? '移除：' + removed.join(' ') + '。' : '', added.length ? '新增：' + added.join(' ') + '。' : '',
        values.length ? '' : '空清單會封鎖這類資源。', catalog.byName[findingName].impact,
        '使用此清單的指令：' + affected.join('、')].filter(Boolean).join(' ');
    $('finding-apply').disabled = errors.length > 0 || JSON.stringify(values) === JSON.stringify(project.directives[findingName]);
    return values;
  }
  $('finding-input').addEventListener('input', previewFinding);
  $('finding-apply').addEventListener('click', () => {
    const values = previewFinding();
    if ($('finding-apply').disabled) return;
    commit(p => { p.directives[findingName] = values; });
    $('finding-dialog').close();
    toast('已更新 ' + findingName + '，可在建立政策中復原。');
  });
  $('open-task').addEventListener('click', () => {
    const task = $('task-choice').value;
    if (task === 'maps-js') {
      showView('guidance');
      $('maps-js-guide').focus();
      $('maps-js-guide').scrollIntoView({ block: 'center' });
    } else openRecipe(task);
  });
  function renderRecipeCards() {
    const query = $('recipe-search').value.trim().toLowerCase();
    const matches = G.recipes.filter(recipe => `${recipe.title} ${recipe.subtitle} ${recipe.category} ${recipe.description} ${recipe.notes.join(' ')}`.toLowerCase().includes(query));
    $('recipe-library').innerHTML = matches.map((recipe, i) => `<article class="recipe-card"><div class="recipe-card-top"><span class="recipe-category">${escape(recipe.category)}</span><span class="recipe-index" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span></div><h4>${escape(recipe.title)}</h4><p class="recipe-subtitle">${escape(recipe.subtitle)}</p><p>${escape(recipe.description)}</p><button class="recipe-button" data-recipe="${recipe.id}">預覽調整 <span aria-hidden="true">→</span></button></article>`).join('');
    $('no-recipes').hidden = matches.length > 0;
  }
  function openRecipe(id) {
    selectedRecipe = G.recipes.find(recipe => recipe.id === id);
    if (!selectedRecipe) return;
    $('recipe-title').textContent = selectedRecipe.title;
    $('recipe-category').textContent = selectedRecipe.category;
    $('recipe-description').textContent = selectedRecipe.description;
    $('recipe-url-field').hidden = $('recipe-url-help').hidden = !selectedRecipe.input;
    $('recipe-url').value = '';
    $('recipe-url').placeholder = selectedRecipe.placeholder || '';
    $('recipe-reference').href = selectedRecipe.source;
    previewRecipe();
    $('recipe-dialog').showModal();
    if (selectedRecipe.input) $('recipe-url').focus();
  }
  function previewRecipe() {
    recipeProposal = null;
    $('apply-recipe').disabled = true;
    const box = $('recipe-preview');
    box.className = 'recipe-preview';
    let notes = selectedRecipe.notes;
    try {
      if (selectedRecipe.input && !$('recipe-url').value.trim()) {
        box.textContent = '填入實際 URL 後，就能預覽將加入的來源。';
      } else {
        recipeProposal = G.proposeRecipe(project, selectedRecipe.id, { url: $('recipe-url').value });
        notes = recipeProposal.notes;
        if (recipeProposal.conflicts.length) {
          box.classList.add('conflict'); box.textContent = recipeProposal.conflicts.join(' ');
        } else if (!recipeProposal.changes.length) box.textContent = '目前政策已包含這項調整，不需要重複加入。';
        else {
          box.innerHTML = `<strong>將調整 ${recipeProposal.changes.length} 項指令</strong><div class="recipe-diff">${recipeProposal.changes.map(change => `<div><code class="diff-before">− ${escape(change.name)} ${change.before === null ? '（原本未明列）' : escape(change.before.join(' ') || '（空清單）')}</code><code class="diff-after">+ ${escape(change.name)} ${escape(change.after.join(' '))};</code></div>`).join('')}</div>`;
          $('apply-recipe').disabled = false;
        }
      }
    } catch (error) { box.classList.add('conflict'); box.textContent = error.message; }
    $('recipe-notes').innerHTML = notes.map(note => `<li>${escape(note)}</li>`).join('');
  }
  function invalidateImport() {
    candidate = null;
    $('apply-import').disabled = true;
    $('import-preview').hidden = true;
  }
  function previewImport() {
    const text = $('import-text').value.trim();
    const box = $('import-preview');
    candidate = null;
    box.hidden = false;
    box.className = 'import-preview';
    try {
      let warnings = [];
      if (text.startsWith('{')) candidate = C.importProject(text);
      else {
        const parsed = C.parsePolicy(text);
        warnings = parsed.warnings;
        candidate = { ...C.clone(project), directives: parsed.directives, mode: parsed.mode || project.mode, reportingEndpoint: parsed.reportingEndpoint || '' };
        C.updateRollout(project, candidate);
      }
      const issues = C.validate(candidate);
      const errors = issues.filter(i => i.level === 'error').length;
      box.innerHTML = `<strong>${Object.keys(candidate.directives).length} 項指令 · ${candidate.mode === 'report-only' ? '觀察模式' : '強制模式'}</strong><p>${errors ? `含 ${errors} 項設定錯誤，可載入為草稿，修正後才能匯出部署設定。` : '解析成功。套用後會取代目前規則，可使用復原還原。'}</p>${warnings.map(w => `<p>提醒：${escape(w)}</p>`).join('')}<pre>${escape(C.serializePolicy(candidate.directives))}</pre>`;
      $('apply-import').disabled = false;
    } catch (error) { box.classList.add('error'); box.textContent = error.message; $('apply-import').disabled = true; }
  }
  function simulate() {
    hasSimulated = true;
    const result = C.simulate(project, { type: $('sim-type').value, kind: $('sim-kind').value, url: $('sim-url').value.trim(), nonce: $('sim-nonce').value.trim(), hash: $('sim-hash').value.trim(), dynamic: $('sim-dynamic').checked });
    const titles = { allowed: '來源規則允許', blocked: result.enforced ? '政策會封鎖' : '若強制執行，將會封鎖', unknown: '需要進一步實測' };
    const effect = result.status === 'blocked' ? result.enforced ? '目前是強制模式：此違規行為會受到阻擋。' : '目前是觀察模式：此 CSP 不會強制封鎖，請檢查 Console 或回報。' : result.status === 'allowed' ? '此結果僅代表 CSP 來源規則；其他瀏覽器限制仍可能阻擋。' : '簡化模擬無法確認結果，請在目標瀏覽器執行實際流程。';
    $('simulation-result').className = 'panel simulation-result ' + result.status;
    $('simulation-result').innerHTML = `<span class="result-icon" aria-hidden="true">${{ allowed: '✓', blocked: '!', unknown: '?' }[result.status]}</span><h3>${titles[result.status]}</h3><p>${escape(result.reason)}</p><pre>${result.directive ? escape(result.directive + ' ' + (result.values.join(' ') || '（空來源清單）')) : '沒有有效的來源指令'}</pre><p>回退順序：${escape(result.chain.join(' → '))}</p><p class="enforcement-note">${escape(effect)}</p>`;
  }
  function syncSimulationKind() {
    const type = $('sim-type').value;
    const scriptOrStyle = /^(script|style)-src/.test(type);
    const attr = type.endsWith('-attr');
    [...$('sim-kind').options].forEach(option => { option.disabled = (option.value === 'inline' && !scriptOrStyle) || (option.value === 'external' && attr) || (option.value === 'eval' && !type.startsWith('script')); });
    if ($('sim-kind').selectedOptions[0].disabled) $('sim-kind').value = attr ? 'inline' : 'external';
    $('sim-url-field').hidden = $('sim-kind').value !== 'external';
    if (hasSimulated) simulate();
  }
  function download(content, filename, mime = 'text/plain') {
    const url = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('已建立下載；請確認瀏覽器的下載項目。');
  }
  function fileStem() { return project.name.replace(/[^\p{L}\p{N}_.-]/gu, '-').slice(0, 70) || 'csp-policy'; }
  function refreshStorage() {
    let exists = false;
    try { exists = !!localStorage.getItem(storageKey); } catch { /* private browsing may disable storage */ }
    $('load-local').hidden = $('clear-local').hidden = !exists;
  }

  $('scenario-cards').innerHTML = catalog.scenarios.map(s => `<button class="scenario-card" data-scenario="${s.id}"><span class="scenario-number">${s.icon}</span><span class="scenario-arrow" aria-hidden="true">↗</span><strong>${escape(s.name)}</strong><span class="scenario-tag">${escape(s.tag)}</span><p>${escape(s.description)}</p></button>`).join('');
  $('rule-filters').innerHTML = ['全部', '基礎', '資源', '邊界', '進階', '回報', '其他'].map(g => `<button data-group="${g}" class="${g === group ? 'selected' : ''}" aria-pressed="${g === group}">${g}</button>`).join('');
  document.addEventListener('click', event => {
    const button = event.target.closest('button, a');
    if (!button) return;
    if (button.dataset.previewFinding) {
      findingName = button.dataset.previewFinding;
      const current = C.effectiveDirective(project.directives, findingName);
      $('finding-title').textContent = '預覽修改 ' + findingName;
      $('finding-before').textContent = current.name ? '目前生效：' + C.serializePolicy({ [current.name]: current.values }) : '目前未限制此類資源。';
      $('finding-input').value = (current.values || []).join(' ');
      previewFinding();
      $('finding-dialog').showModal();
    }
    if (button.dataset.editFinding) {
      const name = button.dataset.editFinding;
      $('rule-search').value = '';
      $('enabled-only').checked = false;
      document.querySelector('[data-group="全部"]').click();
      showView('editor');
      const card = [...document.querySelectorAll('.rule-card')].find(item => item.dataset.rule === name);
      card.open = true;
      (card.querySelector('textarea:not(:disabled)') || card.querySelector('[data-enable]')).focus();
      card.scrollIntoView({ block: 'center' });
    }
    if (button.dataset.action === 'open-import') { event.preventDefault(); invalidateImport(); $('import-dialog').showModal(); $('import-text').focus(); }
    if (button.dataset.action === 'open-response') {
      $('response-mode').textContent = project.mode === 'report-only' ? '草稿 · Report-Only' : '草稿 · Enforce';
      $('response-dialog').showModal();
      $('response-text').focus();
    }
    if (button.dataset.action === 'download-project') download(C.exportProject(project), fileStem() + '.csp.json', 'application/json');
    if (button.dataset.action === 'jump-output') { $('policy-output').scrollIntoView({ block: 'center' }); $('policy-output').focus({ preventScroll: true }); }
    if (button.dataset.close) $(button.dataset.close).close();
    if (button.dataset.view || button.dataset.go) { event.preventDefault(); showView(button.dataset.view || button.dataset.go, true); }
    if (button.dataset.scenario) chooseScenario(button.dataset.scenario);
    if (button.dataset.recipe) openRecipe(button.dataset.recipe);
    if (button.dataset.action === 'open-hash') {
      showView('editor');
      document.querySelector('.advanced-panel details').open = true;
      $('hash-target').value = owns(project.directives, 'script-src-elem') ? 'script-src-elem' : 'script-src';
      $('hash-content').scrollIntoView({ block: 'center' }); $('hash-content').focus({ preventScroll: true });
    }
    if (button.dataset.mode) commit(p => { p.mode = button.dataset.mode; });
    if (button.dataset.group) {
      group = button.dataset.group;
      document.querySelectorAll('[data-group]').forEach(b => { const selected = b.dataset.group === group; b.classList.toggle('selected', selected); b.setAttribute('aria-pressed', String(selected)); });
      updateCards();
    }
    if (button.dataset.source) {
      const name = button.dataset.dir, value = button.dataset.source;
      commit(p => {
        let values = p.directives[name] || [];
        if (values.includes(value)) values = values.filter(v => v !== value);
        else values = value === "'none'" ? [value] : [...values.filter(v => v !== "'none'"), value];
        p.directives[name] = values;
      });
    }
    if (button.dataset.example) {
      $('sim-nonce').value = $('sim-hash').value = ''; $('sim-dynamic').checked = false;
      $('sim-type').value = button.dataset.example === 'same' ? 'img-src' : 'script-src-elem';
      $('sim-kind').value = button.dataset.example === 'inline' ? 'inline' : 'external';
      $('sim-url').value = button.dataset.example === 'same' ? project.origin + '/image.png' : 'https://cdn.example.net/app.js';
      syncSimulationKind(); simulate();
    }
  });
  $('project-name').addEventListener('input', event => commit(p => { p.name = event.target.value; }, 'name'));
  $('view-rollout').addEventListener('change', event => {
    const { rolloutCheck, rolloutFlow } = event.target.dataset;
    if (owns(project.rollout.checks, rolloutCheck)) commit(p => { p.rollout.checks[rolloutCheck] = event.target.checked; });
    if (owns(project.rollout.flows, rolloutFlow) && ['pending', 'pass', 'fail'].includes(event.target.value)) {
      const status = event.target.value;
      commit(p => { p.rollout.flows[rolloutFlow] = { status, testedRevision: status === 'pending' ? null : p.rollout.revision, needsRetest: false }; });
    }
  });
  $('project-origin').addEventListener('input', event => commit(p => { p.origin = event.target.value.trim(); }, 'origin'));
  $('reporting-endpoint').addEventListener('input', event => commit(p => { p.reportingEndpoint = event.target.value.trim(); }, 'reporting'));
  $('rule-search').addEventListener('input', updateCards);
  $('recipe-search').addEventListener('input', renderRecipeCards);
  $('recipe-url').addEventListener('input', previewRecipe);
  $('apply-recipe').addEventListener('click', () => {
    if (!recipeProposal || recipeProposal.conflicts.length || !recipeProposal.changes.length) return;
    const next = C.clone(recipeProposal.project);
    commit(p => Object.assign(p, next));
    $('recipe-dialog').close(); recipeProposal = null;
    renderRules(); showView('editor', true); toast('已加入整合所需來源，保留其餘設定；可使用復原還原。');
  });
  $('enabled-only').addEventListener('change', updateCards);
  $('directives').addEventListener('change', event => {
    if (event.target.dataset.enable) {
      const name = event.target.dataset.enable;
      commit(p => { if (event.target.checked) p.directives[name] = []; else delete p.directives[name]; });
    }
  });
  $('directives').addEventListener('input', event => {
    const name = event.target.dataset.values;
    if (name) commit(p => { p.directives[name] = [...new Set(event.target.value.trim().split(/\s+/).filter(Boolean))]; }, 'values-' + name);
  });
  $('undo').addEventListener('click', () => { if (!history.length) return; future.push(C.clone(project)); project = history.pop(); lastEdit.key = null; renderDerived(); renderRules(); toast('已復原。'); });
  $('redo').addEventListener('click', () => { if (!future.length) return; history.push(C.clone(project)); project = future.pop(); lastEdit.key = null; renderDerived(); renderRules(); toast('已重做。'); });
  $('output-format').addEventListener('change', renderOutput);
  $('iis-scope').addEventListener('change', renderOutput);
  if (location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
    $('iis-guide').href = 'docs/iis-deployment.md';
  }
  $('compare-response').addEventListener('click', compareResponse);
  $('response-text').addEventListener('input', () => $('response-result').replaceChildren());
  $('response-dialog').addEventListener('close', () => {
    $('response-text').value = '';
    $('response-result').replaceChildren();
  });
  $('copy-output').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('policy-output').value); toast('已複製目前格式的設定。'); }
    catch { $('policy-output').focus(); $('policy-output').select(); toast('瀏覽器未允許自動複製，已選取內容；請使用 Ctrl/Cmd+C。'); }
  });
  $('download-output').addEventListener('click', () => {
    const format = outputFormat();
    const filename = format === 'iis' ? 'web.config' : format === 'iis-fragment' ? 'customHeaders.fragment.txt'
      : fileStem() + ({ json: '.csp.json', meta: '.meta.txt', nginx: '.nginx.conf', apache: '.apache.conf' }[format] || '.csp.txt');
    download($('policy-output').value, filename, { iis: 'application/xml', json: 'application/json' }[format]);
  });
  $('import-text').addEventListener('input', invalidateImport);
  $('preview-import').addEventListener('click', previewImport);
  $('import-file').addEventListener('change', async event => {
    invalidateImport();
    const file = event.target.files[0];
    if (!file) return;
    try { if (file.size > 200000) throw new Error('檔案超過 200 KB，請改用較小的政策檔。'); $('import-text').value = await file.text(); previewImport(); }
    catch (error) { $('import-preview').hidden = false; $('import-preview').className = 'import-preview error'; $('import-preview').textContent = error.message; }
    event.target.value = '';
  });
  $('apply-import').addEventListener('click', () => {
    if (!candidate) return;
    const next = C.clone(candidate); baseline = C.clone(next.directives);
    replaceProject(next);
    candidate = null; $('import-dialog').close(); renderRules(); renderChanges(); showView('editor'); toast('已匯入政策；可繼續編輯，或使用復原還原。');
  });
  $('apply-scenario').addEventListener('click', () => {
    const next = C.createProject(scenarioId);
    commit(p => { p.directives = next.directives; p.mode = next.mode; p.reportingEndpoint = ''; });
    $('scenario-dialog').close(); renderRules(); showView('editor'); toast('已套用情境並切回觀察模式；請依實際網站調整。');
  });
  $('save-local').addEventListener('click', () => { try { localStorage.setItem(storageKey, C.exportProject(project)); refreshStorage(); toast('已儲存在此瀏覽器；不會上傳，也不會自動儲存後續變更。'); } catch { toast('此瀏覽器無法儲存資料，請下載 JSON 專案備份。'); } });
  $('load-local').addEventListener('click', () => { try { $('import-text').value = localStorage.getItem(storageKey) || ''; $('import-dialog').showModal(); previewImport(); } catch { toast('讀取本機草稿失敗，請改用 JSON 備份。'); } });
  $('clear-local').addEventListener('click', () => { try { localStorage.removeItem(storageKey); refreshStorage(); toast('已刪除瀏覽器中的草稿，目前編輯內容仍保留。'); } catch { toast('無法存取瀏覽器儲存空間。'); } });
  $('hash-content').addEventListener('input', () => { hash = ''; $('hash-result').textContent = ''; $('add-hash').disabled = true; });
  $('hash-algorithm').addEventListener('change', () => { hash = ''; $('hash-result').textContent = ''; $('add-hash').disabled = true; });
  $('calculate-hash').addEventListener('click', async () => {
    const text = $('hash-content').value;
    const algorithm = $('hash-algorithm').value;
    try { const value = await C.hashSource(text, algorithm); if (text !== $('hash-content').value || algorithm !== $('hash-algorithm').value) return; hash = value; $('hash-result').textContent = value; $('add-hash').disabled = false; }
    catch (error) { toast(error.message); }
  });
  function renderHashPreview() {
    const name = $('hash-target').value;
    const preview = C.proposeHash(project.directives, name, hash, $('hash-strategy').value);
    $('hash-before').textContent = preview.before.name
      ? C.serializePolicy({ [preview.before.name]: preview.before.values }) + (!preview.before.values.length ? '（空清單，封鎖）' : '')
      : '未設定來源限制';
    $('hash-after').textContent = C.serializePolicy({ [name]: preview.after });
    $('hash-policy').textContent = C.serializePolicy({ ...project.directives, [name]: preview.after }).split('; ').join(';\n');
    $('hash-impact').replaceChildren(...preview.notes.map(note => {
      const li = document.createElement('li');
      li.textContent = note;
      return li;
    }));
    $('apply-hash').disabled = !hash || !preview.canApply;
    return preview;
  }
  $('add-hash').addEventListener('click', () => {
    if (!hash) return;
    $('hash-strategy').value = 'preserve';
    renderHashPreview();
    $('hash-dialog').showModal();
  });
  $('hash-strategy').addEventListener('change', renderHashPreview);
  $('apply-hash').addEventListener('click', () => {
    const preview = renderHashPreview();
    if (!hash || !preview.canApply) return;
    const name = $('hash-target').value;
    commit(p => { p.directives[name] = preview.after; });
    $('hash-dialog').close();
    toast('已套用 ' + name + ' 的雜湊規則，可按「復原」還原。');
  });
  $('run-simulation').addEventListener('click', simulate);
  $('sim-type').addEventListener('change', syncSimulationKind);
  $('sim-kind').addEventListener('change', syncSimulationKind);
  for (const id of ['sim-url', 'sim-nonce', 'sim-hash', 'sim-dynamic']) $(id).addEventListener('input', () => { if (hasSimulated) simulate(); });
  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
  $('baseline-snippet').textContent = C.serializePolicy(C.createProject('baseline').directives).split('; ').join(';\n');
  initRollout(); renderRecipeCards(); renderRules(true); renderDerived(); refreshStorage(); showView(location.hash.slice(1));
})();
