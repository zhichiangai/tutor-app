// Local, synthetic data only. No production RPC or publicly discoverable profiles.
const hosts = new Set(['localhost', '127.0.0.1', '[::1]']);
const local = url => {
  try {
    const u = new URL(url);
    return hosts.has(u.hostname) && ['http:', 'https:'].includes(u.protocol);
  } catch { return false; }
};

export function canRecruitPilot(client, role, team = false) {
  return !team && ['teacher', 'student', 'parent'].includes(role)
    && local(globalThis.location?.href) && local(client?.supabaseUrl)
    && (!client.rest?.url || local(client.rest.url));
}

export function matchPilotCards(cards, filters) {
  const code = filters.code?.trim().toUpperCase();
  return cards.filter(card => code ? card.code === code :
    ['subject', 'area', 'time'].every(k => !filters[k] || filters[k] === card[k]));
}

function append(parent, tag, text, style) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (style) node.className = 'rp-' + style;
  parent.append(node);
  return node;
}

const errors = {
  'not available': '對方已暫停刊登或無法聯絡，請重新整理列表。',
  'not allowed': '只限指定的隔離測試帳號使用。',
  'guardian required': '請由家長協助聯絡老師。',
  'invalid listing': '請確認各欄位及刊登範圍。',
  'stale': '這份資料剛剛有變動，請重新整理再確認。',
  'slow down': '操作次數較多，請稍後再試。',
  'monthly limit': '已達本月邀約上限，既有對話仍可繼續。'
};

export async function openRecruitPilot({client, role, team, valid, onRoom}) {
  const allowed = () => canRecruitPilot(client, role, team) && valid();
  if (!allowed() || document.querySelector('dialog.rp-pilot[open]')) return;
  if (!document.querySelector('link[data-recruit-pilot]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('./recruitment-pilot.css', import.meta.url).href;
    css.dataset.recruitPilot = 'yes';
    document.head.append(css);
  }

  const teacher = role === 'teacher', student = role === 'student';
  const heading = teacher ? '找學生' : '找老師';
  const root = append(document.body, 'dialog', '', 'pilot');
  root.dataset.role = role;
  root.setAttribute('aria-label', heading + ' · 隔離試用');
  const head = append(root, 'header');
  const title = append(head, 'div');
  append(title, 'small', '個人家教  ·  隔離試用');
  append(title, 'h2', heading);
  const close = append(head, 'button', '關閉');
  close.type = 'button';
  close.onclick = () => root.close();
  const body = append(root, 'div', '', 'body');
  const status = append(root, 'div', '', 'notice');
  status.setAttribute('role', 'status');
  let data, busy = false, selected = {}, room;
  const notice = text => { status.textContent = text; };
  function view() {
    body.replaceChildren();
    body.scrollTop = 0;
    notice('');
  }
  function button(parent, label, action, style) {
    const b = append(parent, 'button', label, style);
    b.type = 'button';
    b.onclick = () => run(action);
    return b;
  }
  async function run(fn) {
    if (!allowed()) { root.close(); return; }
    if (busy || !root.open) return;
    busy = true;
    body.inert = true;
    try {
      await fn();
    } catch (e) {
      if (!allowed()) { root.close(); return; }
      const message = errors[e?.message] || '暫時無法連線，請確認刊登狀態後再試。';
      status.replaceChildren();
      append(status, 'span', message);
      button(status, '重新整理', () => reload());
    } finally {
      busy = false;
      body.inert = false;
    }
  }
  async function request(action, payload = {}) {
    if (!allowed() || !root.open) throw Error('not allowed');
    notice('處理中…');
    const response = await client.rpc('recruit_pilot', {action, persona:role, payload});
    if (!allowed() || !root.open) throw Error('not allowed');
    if (response.error || !response.data) throw response.error || Error();
    notice('');
    return response.data;
  }
  async function reload(message = '') {
    data = await request('list');
    home();
    notice(message);
  }
  function select(parent, label, key, value, all) {
    const field = append(parent, 'label', label);
    const menu = append(field, 'select');
    menu.name = key;
    if (all) append(menu, 'option', all).value = '';
    for (const item of data[key]) append(menu, 'option', key === 'price' ? 'NT$' + item : String(item)).value = item;
    if (value != null) menu.value = value;
    return menu;
  }
  function group(parent) { return append(parent, 'div', '', 'group'); }
  function back() { button(body, '‹ 回到' + heading, home, 'back'); }

  function showCard(parent, card, mine = false) {
    const container = append(parent, 'section', '', 'listing');
    const top = append(container, 'div', '', 'identity');
    const family = mine ? !teacher : teacher;
    const initial = append(top, 'span', family ? '家' : card.name[0], 'initial');
    initial.setAttribute('aria-hidden', 'true');
    const who = append(top, 'div');
    append(who, 'h3', family ? card.subject : card.name);
    append(who, 'small', family ? '家長徵師' : card.subject);
    if (!student && card.price != null) {
      const price = append(top, 'div', '', 'rate');
      append(price, 'strong', 'NT$' + card.price);
      append(price, 'small', family ? '每小時預算' : '每小時');
    }
    append(container, 'p', card.about);
    const tags = append(container, 'div', '', 'tags');
    append(tags, 'span', card.area);
    append(tags, 'span', card.time);
    append(tags, 'span', '實體');
    return container;
  }
  function home() {
    view();
    const mine = data.mine;
    if (!student) {
      const intro = append(body, 'section', '', 'feature');
      append(intro, 'small', mine?.live ? '刊登中 · 僅指定測試帳號可見' : mine ? '已暫停 · 對話仍保留' : '只在隔離環境內展示');
      append(intro, 'h3', mine ? mine.subject + ' · ' + mine.time : teacher ? '也讓家長主動找到你' : '想請老師主動聯絡？');
      const actions = group(intro);
      button(actions, mine?.live ? (teacher ? '編輯招生名片' : '編輯需求') : mine ? '重新刊登' :
        (teacher ? '建立招生名片' : '刊登需求'), edit, 'primary');
      if (mine?.live) button(actions, teacher ? '暫停招生' : '暫停刊登', async () => {
        await request('pause', {revision:mine.revision});
        await reload('已從列表隱藏，既有對話仍可繼續。');
      });
    } else {
      const info = append(body, 'section', '', 'feature');
      append(info, 'h3', '喜歡哪位老師？');
      append(info, 'p', '把老師的名片編號交給家長，由家長協助聯絡。');
    }
    const bar = append(body, 'div', '', 'bar');
    append(bar, 'h3', teacher ? '家庭需求' : '招生中的老師');
    button(bar, '更新列表', () => reload(), 'back');
    const filters = group(body);
    for (const [k,label,all] of [['subject','科目','所有科目'],['area','地區','所有地區'],['time','時段','不限時段']]) {
      const menu = select(filters,label,k,selected[k],all);
      menu.onchange = () => { selected[k] = menu.value; selected.code = ''; if (code) code.value = ''; renderCards(); };
    }
    let code;
    if (role === 'parent') {
      const box = append(body, 'details', '', 'codebox');
      append(box, 'summary', '有孩子分享的名片編號？');
      box.open = !!selected.code;
      const row = group(box);
      code = append(row, 'input');
      code.placeholder = '輸入 8 碼編號';
      code.autocomplete = 'off';
      code.maxLength = 8;
      code.setAttribute('aria-label','名片編號');
      code.value = selected.code || '';
      const lookup = () => {
        if (!/^[a-f0-9]{8}$/i.test(code.value.trim())) { notice('請輸入老師名片上的 8 碼英數編號。');return; }
        selected = {code:code.value.trim().toUpperCase()};
        home();
      };
      button(row,'查找名片',lookup);
      code.onkeydown = event => {
        if (event.key === 'Enter' && !event.isComposing) {event.preventDefault(); run(lookup);}
      };
    }
    const results = append(body, 'div', '', 'results');
    function renderCards() {
      results.replaceChildren();
      notice('');
      const cards = matchPilotCards(data.cards, selected);
      const line = append(results, 'div', '', 'bar');
      const count = append(line, 'small', (selected.code ? '編號 ' + selected.code + ' · ' : '') + '共 ' + cards.length + ' 筆');
      count.setAttribute('role','status');
      if (Object.values(selected).some(Boolean)) button(line, '清除條件', () => { selected={};home(); }, 'back');
      if (!cards.length) {
        const empty = append(results, 'section', '', 'empty');
        append(empty,'h3', selected.code ? '找不到這張名片' : '暫時沒有符合的' + (teacher ? '需求' : '老師'));
        append(empty,'p', selected.code ? '請核對編號，老師也可能已暫停招生。' : student ? '換個條件，或稍後再來看看。' :
          '可以調整條件，或管理自己刊登的' + (teacher ? '名片。' : '需求。'));
      }
      for (const card of cards) {
        const tile = showCard(results,card);
        button(tile, student ? '請家長幫我聯絡' : teacher ? '回覆需求' : '傳訊息', () => contact(card), 'primary');
      }
    }
    renderCards();
  }
  function edit() {
    view();back();
    const mine = data.mine;
    const form = append(body,'section','','form');
    append(form,'h3',teacher ? '我的招生名片' : '我想找家教');
    append(form,'p',teacher ? '使用教學暱稱。聯絡方式由你在私人對話決定。' : '匿名刊登，不顯示孩子姓名、學校、住址或聯絡資料。');
    const values = {};
    if (teacher) values.name = select(form,'教學暱稱','name',mine?.name);
    const row = group(form);
    values.subject = select(row,'年段與科目','subject',mine?.subject);
    values.area = select(row,'上課地區','area',mine?.area);
    const timing = group(form);
    values.time = select(timing,'方便時段','time',mine?.time);
    values.price = select(timing,teacher ? '每小時鐘點費' : '每小時預算','price',mine?.price ?? (teacher?800:850));
    values.about = select(form,teacher ? '教學特色' : '學習目標','about',mine?.about);
    append(body,'small','刊登預覽');
    const preview = append(body,'div');
    const makeCard = () => ({name:'家長徵師',...Object.fromEntries(Object.entries(values).map(([k,node])=>[k,node.value]))});
    const renderPreview = () => {preview.replaceChildren();showCard(preview,makeCard(),true);};
    renderPreview();
    const label = append(body,'label','','consent');
    const consent = append(label,'input');
    consent.type = 'checkbox';
    append(label,'span','同意上述內容僅在隔離測試列表顯示，並接受站內詢問。');
    form.onchange = () => { consent.checked=false;renderPreview(); };
    button(body,mine?.live ? '儲存並更新' : teacher ? '刊登招生名片' : '確認刊登需求', async () => {
      if (!consent.checked) {notice('請先確認名片內容及刊登範圍。');return;}
      await request('publish',{...makeCard(),revision:mine?.revision||0,consent:'yes'});
      await reload('已在隔離列表刊登，可隨時暫停。');
    },'primary');
  }
  function contact(card) {
    view();back();
    showCard(body,card);
    const box = append(body,'section','','feature');
    if (student) {
      append(box,'h3','請家長查找這張名片');
      append(box,'strong',card.code,'code');
      append(box,'p','請家長登入自己的帳號，到「找老師」輸入這組編號，再決定是否聯絡。老師不會收到你的資料。');
      button(box,'複製名片編號',async()=>{
        try { await navigator.clipboard.writeText(card.code);notice('已複製，請只交給家長。'); }
        catch {notice('請將畫面上的 8 碼編號交給家長。');}
      },'primary');
      return;
    }
    append(box,'h3','第一則訊息');
    append(box,'p',(teacher ? '您好，我想回覆您刊登的' : '老師您好，我想詢問您刊登的') + card.subject + '，' + card.time + '方便討論試教嗎？');
    append(box,'small','若雙方已有這次招生的對話，會直接開啟，不重複傳送。試教時間與費用另行確認。');
    button(box,'確認並開啟對話',async()=>{
      const result = await request('contact',{code:card.code,revision:card.revision});
      if (!result.id) throw Error();
      room = result.id;
      root.close();
    },'primary');
  }
  const finished = new Promise(resolve => {
    const guard = setInterval(() => { if (!allowed()) root.close(); },1000);
    root.onclose = () => {
      clearInterval(guard);
      root.remove();
      resolve(room && allowed() ? {id:room} : undefined);
    };
  });
  root.showModal();
  await run(() => reload());
  const result = await finished;
  if (result && onRoom) await onRoom(result.id);
  return result;
}
