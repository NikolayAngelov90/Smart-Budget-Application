"""Builds epic-17-wireframes.html: mid-fidelity wireframes in Quiet Ledger's palette.
Six screens, each at 430 (mobile) and 1440 (desktop), plus two transaction months measured
on the phone. Bulgarian, as the app shows it.

  python epic-17-wireframes.py epic-17-wireframes.html

Revised 2026-12-24 with Niki's approved changes (spec section 8)."""
import sys

OUT = sys.argv[1]

CSS = """
:root{--canvas:#F6F5F2;--surface:#fff;--sunken:#EDECE7;--ink:#1A1C1A;--muted:#5F5B52;--subtle:#6E6A60;
--border:#E4E2DC;--accent:#0B5E4A;--accent-subtle:#E9F3EF;--expense:#AC4C30;--expense-subtle:#FBEFEA;
--warn:#85561A;--warn-subtle:#FBF3E2}
*{box-sizing:border-box}body{margin:0;background:#d9d6cf;font-family:Onest,"Segoe UI",system-ui,sans-serif;color:var(--ink)}
h1.page{font:600 28px/1.2 "Space Grotesk","Segoe UI",sans-serif;margin:0 0 4px}
.intro{max-width:1100px;margin:24px auto;padding:0 24px}
.intro h1{font:700 26px "Space Grotesk","Segoe UI",sans-serif;margin:0 0 6px}.intro p{margin:4px 0;color:#333}
.row{display:flex;gap:32px;align-items:flex-start;justify-content:flex-start;flex-wrap:wrap;margin:0 auto 56px;padding:0 24px}
.label{font:600 15px "Space Grotesk",sans-serif;margin:0 0 8px;color:#222}
.phone{width:430px;min-height:932px;background:var(--canvas);border-radius:36px;overflow:hidden;position:relative;border:8px solid #1b1a16;padding-bottom:96px}
.desk{width:1440px;min-height:900px;background:var(--canvas);display:flex;border:1px solid #bbb;transform-origin:top left}
.deskwrap{width:1440px}
.status{height:47px}.top{display:flex;justify-content:space-between;align-items:center;padding:8px 20px 12px}
.brand{display:flex;gap:10px;align-items:center;font-weight:600}.logo{width:32px;height:32px;border-radius:9px;background:var(--accent)}
.avatar{width:36px;height:36px;border-radius:50%;background:var(--accent);color:#fff;display:grid;place-items:center;font-weight:600}
.content{padding:4px 18px}.card{background:var(--surface);border:1px solid var(--border);border-radius:20px;padding:16px;margin-bottom:14px}
.hero .greet{display:flex;justify-content:space-between;align-items:center;font-size:14px;color:var(--muted)}
.chip{display:inline-flex;gap:6px;align-items:center;border:1px solid #e7c98f;background:var(--warn-subtle);color:var(--warn);border-radius:999px;padding:4px 10px;font-size:13px;font-weight:600}
.seg{display:flex;background:var(--sunken);border-radius:12px;padding:4px;margin:12px 0}.seg span{flex:1;text-align:center;padding:8px 0;font-size:13px;color:var(--muted);border-radius:9px}.seg .on{background:#fff;color:var(--ink);font-weight:600}
.big{font:700 40px "Space Grotesk",sans-serif;letter-spacing:-1px}.bar{height:10px;border-radius:5px;background:linear-gradient(90deg,var(--accent) 0 68%,var(--expense) 68%);margin:10px 0}
.trio{display:flex;justify-content:space-between;font-size:12px;color:var(--muted)}.trio b{display:block;font-size:15px;color:var(--ink)}
.sentence{font-size:14px;color:var(--muted);margin-top:8px}
.attn{background:var(--warn-subtle);border:1px solid #efd9ad;border-radius:16px;padding:12px 14px;display:flex;gap:10px;align-items:flex-start;margin-bottom:14px;font-size:14px}
.attn .dot{width:22px;height:22px;border-radius:50%;background:#c9862a;flex:none;margin-top:1px}.attn b{display:block}.attn a{color:var(--accent);font-weight:600;font-size:13px}
.tiles{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px}
.tile{background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:14px;min-height:96px;display:flex;flex-direction:column;justify-content:space-between}
.tile .t{display:flex;justify-content:space-between;font-weight:600;font-size:14px}.tile .t i{color:var(--subtle);font-style:normal}
.tile .v{font:600 16px "Space Grotesk",sans-serif}.tile .v small{display:block;font:400 12px Onest,sans-serif;color:var(--muted)}
.tile.dim{opacity:.55}.tile .ico{width:28px;height:28px;border-radius:8px;background:var(--accent-subtle)}
h2{font:600 18px "Space Grotesk",sans-serif;margin:18px 0 10px;display:flex;justify-content:space-between;align-items:baseline}h2 a{font:600 13px Onest,"Segoe UI",sans-serif;color:var(--accent)}
.sec{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--accent);font-weight:700;margin:18px 0 8px}
.list .r{display:flex;justify-content:space-between;align-items:center;padding:0 14px;height:56px;border-top:1px solid var(--border);font-size:14px}.list .r:first-child{border-top:0}
.list .r .l{display:flex;gap:10px;align-items:center}.list .r small{display:block;color:var(--muted);font-size:12px}
.cdot{width:10px;height:10px;border-radius:50%;flex:none}.neg{color:var(--expense);font-weight:600}.pos{color:var(--accent);font-weight:600}
.list{background:var(--surface);border:1px solid var(--border);border-radius:16px;overflow:hidden;margin-bottom:14px}
.sticky{position:relative;display:flex;justify-content:space-between;background:var(--canvas);padding:10px 4px 6px;font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.sticky.stuck{background:rgba(246,245,242,.95);border-bottom:1px solid var(--border);box-shadow:0 2px 6px rgba(0,0,0,.04)}
.nav{position:absolute;left:0;right:0;bottom:0;height:86px;background:#fff;border-top:1px solid var(--border);display:flex;justify-content:space-around;align-items:flex-start;padding-top:10px;font-size:12px;color:var(--muted)}
.nav span{display:flex;flex-direction:column;align-items:center;gap:4px;min-width:60px}.nav span::before{content:"";width:22px;height:22px;border-radius:6px;background:#cfcabf}
.nav .on{color:var(--accent);font-weight:600}.nav .on::before{background:var(--accent)}
.nav .add{margin-top:-26px}.nav .add::before{width:58px;height:58px;border-radius:18px;background:var(--accent)}
.back{display:flex;gap:6px;align-items:center;color:var(--accent);font-weight:600;font-size:14px;margin:4px 0 10px}
.hubrow{display:flex;gap:14px;align-items:center;padding:0 16px;min-height:64px;border-top:1px solid var(--border)}.hubrow:first-child{border-top:0}
.hubrow .ico{width:26px;height:26px;border-radius:7px;background:var(--accent-subtle);flex:none}.hubrow .m{flex:1}.hubrow .m b{display:block;font-size:15px}.hubrow .m small{color:var(--muted);font-size:13px}.hubrow .val{font:600 14px "Space Grotesk","Segoe UI",sans-serif;color:var(--ink)}.hubrow .chev{color:var(--subtle)}
.tabs{display:flex;gap:6px;background:var(--sunken);border-radius:12px;padding:4px;margin:10px 0 14px}.tabs span{flex:1;text-align:center;padding:9px 0;border-radius:9px;font-size:14px;color:var(--muted)}.tabs .on{background:#fff;color:var(--ink);font-weight:600}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:44px;padding:0 16px;border-radius:12px;font-weight:600;font-size:14px}
.btn.primary{background:var(--accent);color:#fff}.btn.ghost{border:1px solid var(--border);background:#fff}
.search{display:flex;gap:8px;margin:10px 0}.search .in{flex:1;height:44px;border:1px solid var(--border);border-radius:12px;background:#fff;display:flex;align-items:center;padding:0 12px;color:var(--subtle);font-size:14px}
.sq{width:44px;height:44px;border:1px solid var(--border);border-radius:12px;background:#fff;display:grid;place-items:center;color:var(--muted)}
.prog{height:8px;border-radius:4px;background:var(--sunken);overflow:hidden;margin:8px 0 4px}.prog i{display:block;height:100%;background:var(--accent)}
.donut{width:180px;height:180px;border-radius:50%;margin:8px auto;background:conic-gradient(#9b2c2c 0 50%,#c05621 50% 68%,#dd6b20 68% 79%,#b83280 79% 88%,#6b46c1 88% 95%,#2b6cb0 95% 100%);position:relative}
.donut::after{content:"";position:absolute;inset:38px;background:#fff;border-radius:50%}
.side{width:248px;background:var(--canvas);border-right:1px solid var(--border);padding:20px 14px;display:flex;flex-direction:column;gap:4px;font-size:15px}
.side span{padding:10px 12px;border-radius:10px;color:var(--muted)}.side .on{background:var(--accent-subtle);color:var(--accent);font-weight:600}
.main{flex:1;padding:28px 40px}.dgrid{display:grid;grid-template-columns:1.4fr 1fr;gap:20px}.dtiles{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin:16px 0}
.d3{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.d4{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}
.txlist{background:var(--surface);border:1px solid var(--border);border-radius:16px;overflow:hidden;margin-bottom:14px}
.txlist .dh{display:flex;justify-content:space-between;align-items:flex-end;height:24px;padding:0 14px 3px;background:var(--canvas);font-size:12px;font-weight:700;color:var(--muted);border-top:1px solid var(--border)}
.txlist .dh:first-child{border-top:0}.txlist .dh.stuck{box-shadow:0 2px 6px rgba(0,0,0,.05)}
.txlist .r{display:flex;justify-content:space-between;align-items:center;padding:0 14px;height:48px;border-top:1px solid var(--border);font-size:14px}
.txlist .dh+.r{border-top:0}.txlist .r .l{display:flex;gap:10px;align-items:center}.txlist .r small{display:block;color:var(--muted);font-size:12px;line-height:1.2}
.phone .hh .desc{display:none}
.note{font-size:12px;color:#7a5b00;background:#fff6d6;border:1px dashed #d9b84a;border-radius:8px;padding:6px 8px;margin:8px 0}
"""

def phone(body, active):
    nav = ''.join(f'<span class="{"on " if k==active else ""}{"add" if k=="add" else ""}">{t}</span>'
                  for k, t in [('home','Табло'),('tx','Транзакции'),('add','Добави'),('ins','Анализи'),('more','Още')])
    return f'''<div class="phone"><div class="status"></div><div class="top"><div class="brand"><div class="logo"></div>Smart Budget</div><div class="avatar">М</div></div>
<div class="content">{body}</div><div class="nav">{nav}</div></div>'''

def desk(body, active):
    items = [('home','Табло'),('tx','Транзакции'),('ins','Анализи'),('cat','Категории'),('bud','Бюджети'),('goals','Цели'),('hh','Домакинство')]
    side = ''.join(f'<span class="{"on" if k==active else ""}">{t}</span>' for k, t in items)
    return f'''<div class="deskwrap"><div class="desk"><div class="side"><div class="brand" style="margin:0 8px 16px"><div class="logo"></div>Smart Budget</div>{side}<span style="margin-top:auto">Настройки</span></div><div class="main">{body}</div></div></div>'''

HERO = '''<div class="card hero"><div class="greet"><span>Добро утро · ср, 23 дек</span><span class="chip">🔥 6 дни</span></div>
<div class="seg"><span>Седмица</span><span class="on">Месец</span><span>3 месеца</span><span>Година</span></div>
<div style="font-size:12px;color:var(--muted);letter-spacing:.05em">ОСТАВАТ ТОЗИ МЕСЕЦ</div><div class="big">1475,00 €</div><div class="bar"></div>
<div class="trio"><span>Приходи<b class="pos">2780,00 €</b></span><span>Разходи<b class="neg">1305,00 €</b></span></div>
<div class="sentence">Харчите по-бавно от миналия месец.</div></div>'''
ATTN = '''<div class="attn"><div class="dot"></div><div><b>„Храна“: 240,00 € от 200,00 €</b>Над бюджета с 40,00 € този месец. <a>Към бюджетите</a></div></div>'''
TILES = '''<div class="tiles">
<div class="tile"><div class="t">Категории <i>›</i></div><div class="v">Храна · 240 €<small>най-много този месец</small></div></div>
<div class="tile"><div class="t">Бюджети <i>›</i></div><div class="v">1 над бюджета<small>резултат 55 · стабилен</small></div></div>
<div class="tile"><div class="t">Прогноза <i>›</i></div><div class="v">~1640 €<small>до края на месеца</small></div></div>
<div class="tile"><div class="t">Анализи <i>›</i></div><div class="v">3 нови<small>последен: днес</small></div></div></div>'''
RECENT = '''<h2>Последни транзакции <a>Всички</a></h2><div class="list">
<div class="r"><div class="l"><i class="cdot" style="background:#c05621"></i><div>Храна<small>Вечеря</small></div></div><span class="neg">−95,00 €</span></div>
<div class="r"><div class="l"><i class="cdot" style="background:#c05621"></i><div>Храна<small>21 дек</small></div></div><span class="neg">−35,00 €</span></div>
<div class="r"><div class="l"><i class="cdot" style="background:#38a169"></i><div>Свободна практика<small>18 дек</small></div></div><span class="pos">+380,00 €</span></div></div>'''

def home():
    m = phone(HERO + ATTN + TILES + RECENT, 'home')
    d = desk(f'''<h1 class="page">Табло</h1><div class="dgrid"><div>{HERO}</div><div>{ATTN}{RECENT}</div></div>
<div class="dtiles">{TILES.replace('<div class="tiles">','').rsplit('</div>',1)[0]}</div>
<div class="note">Най-много 5 блока: салдо, едно известие, четири плочки, последните 3 транзакции. Всичко останало е на една плочка разстояние.</div>''', 'home')
    return m, d

def tile(t, v, s, dim=False):
    return f'<div class="tile{" dim" if dim else ""}"><div class="t">{t} <i>›</i></div><div class="v">{v}<small>{s}</small></div></div>'

def insights_hub():
    recent = '''<h2>Последни анализи <a>Всички анализи</a></h2><div class="list">
<div class="r"><div class="l"><i class="cdot" style="background:#c05621"></i><div>Разходите за „Храна“ нараснаха с 45%<small>днес</small></div></div><span>›</span></div>
<div class="r"><div class="l"><i class="cdot" style="background:#6b46c1"></i><div>Битовите сметки са стабилни<small>вчера</small></div></div><span>›</span></div>
<div class="r"><div class="l"><i class="cdot" style="background:#0B5E4A"></i><div>Спестихте 53% този месец<small>20 дек</small></div></div><span>›</span></div></div>'''
    secs = [('Този месец', [tile('Категории','Храна · 240 €','най-много'), tile('Прогноза','~1640 €','до края на месеца'), tile('Месец спрямо месец','2 категории','се промениха'), tile('Топлинна карта','сряда','най-скъп ден')]),
            ('Във времето', [tile('Тенденции','−3%','разходи за 3 месеца'), tile('Годишна прогноза','~15 700 €','за година'), tile('Сезонност','януари','най-скъп месец')]),
            ('Планове', [tile('Ценности','Здраве: 0%','от разходите'), tile('План за възстановяване','Създай план','2 категории над обичайното'), tile('Абонаменти','1 активен','15 €/месец')]),
            ('Обзор', [tile('Седмичен обзор','312 €','миналата седмица, +16%')])]
    import re
    def rows(ts):
        out = []
        for t in ts:
            title = re.search(r'<div class="t">(.*?) <i>', t).group(1)
            v = re.search(r'<div class="v">(.*?)<small>(.*?)</small>', t)
            out.append(f'<div class="hubrow"><div class="ico"></div><div class="m"><b>{title}</b><small>{v.group(2)}</small></div><span class="val">{v.group(1)}</span><span class="chev">›</span></div>')
        return '<div class="list">' + ''.join(out) + '</div>'
    body = '<h1 class="page">Анализи</h1>' + recent + ''.join(f'<div class="sec">{n}</div>{rows(ts)}' for n, ts in secs) + '<div class="note">На телефон темите са редове със стойност вдясно (около 1,5 екрана заедно с последните анализи); на компютър са плочки.</div>'
    m = phone(body, 'ins')
    dsecs = ''.join(f'<div class="sec">{n}</div><div class="d4">{"".join(ts)}</div>' for n, ts in secs)
    d = desk(f'<h1 class="page">Анализи</h1><div class="dgrid"><div>{dsecs}</div><div>{recent}<div class="note">Пълният списък с филтри, търсене и скритите анализи е на „Всички анализи“.</div></div></div>', 'ins')
    return m, d

def analysis_page():
    body = '''<div class="back">‹ Анализи</div><h1 class="page">Категории</h1><div style="color:var(--muted);font-size:14px">Този месец · 1305,00 €</div>
<div class="seg"><span>Седмица</span><span class="on">Месец</span><span>3 месеца</span><span>Година</span></div>
<div class="card"><div class="donut"></div></div><div class="list">''' + ''.join(
        f'<div class="r"><div class="l"><i class="cdot" style="background:{c}"></i><div>{n}<small>{k} {"транзакция" if k == 1 else "транзакции"}</small></div></div><span>{a} ›</span></div>'
        for c, n, k, a in [('#9b2c2c','Наем',1,'650,00 €'),('#c05621','Храна',4,'240,00 €'),('#dd6b20','Храна за вкъщи',1,'140,00 €'),('#b83280','Пазаруване',1,'120,00 €'),('#6b46c1','Битови сметки',1,'95,00 €'),('#2b6cb0','Транспорт',1,'45,00 €')]) + '</div><div class="note">Ред → транзакциите в категорията за периода (както при докосване на парче сега).</div>'
    m = phone(body, 'ins')
    head, rest = body.split('<div class="card"><div class="donut"></div></div>', 1)
    d = desk(head + '<div class="dgrid"><div class="card"><div class="donut" style="width:300px;height:300px"></div></div><div>' + rest + '</div></div>', 'ins')
    return m, d

def household():
    rows = [('Разходи и анализи','Общите разходи по категории и анализите',''),('Членове и покани','Кой е в домакинството и кой е поканен','2 члена'),
            ('Споделяне и прозрачност','Какво виждат другите членове','Стандартно'),('Джобни и вноски','Вашите лични джобни и как се разпределят вноските','Джобни: 150 €'),('Общи цели','Цели, за които спестявате заедно','1 цел')]
    hub = '<div class="list hh">' + ''.join(f'<div class="hubrow"><div class="ico"></div><div class="m"><b>{t}</b><small class="desc">{s}</small></div><span class="val">{v}</span><span class="chev">›</span></div>' for t, s, v in rows) + '</div>'
    summ = '''<div class="card"><div style="display:flex;justify-content:space-between"><div><b style="font-size:17px">Нашият дом</b><div style="color:var(--muted);font-size:14px">Вие сте администратор на това домакинство</div></div></div>
<div class="trio" style="margin-top:12px"><span>Членове<b>2</b></span><span>Общи разходи този месец<b>250,00 €</b></span></div></div>'''
    note = '<div class="note">Редът „Разходи и анализи“ е без стойност: сборът е в картата отгоре. На телефон редовете са без описание (не се събира на един ред); на компютър описанието остава.</div>'
    m = phone('<h1 class="page">Домакинство</h1>' + summ + hub + note, 'more')
    d = desk('<h1 class="page">Домакинство</h1><div class="dgrid"><div>' + hub + '</div><div>' + summ + '</div></div>', 'hh')
    return m, d

def goals():
    tabs = '<div class="tabs"><span>Цели</span><span class="on">Желания</span><span>Симулатор</span></div>'
    wl = '''<div style="display:flex;justify-content:space-between;align-items:center"><span style="color:var(--muted);font-size:14px">Как покупката ще се отрази на бюджета и целите</span></div>
<div style="margin:12px 0"><span class="btn primary">+ Добави желание</span></div>
<div class="list"><div class="r" style="height:auto;padding:12px 14px;display:block"><div style="display:flex;justify-content:space-between"><b>Велосипед</b><b>650,00 €</b></div><small style="color:var(--muted)">Салдо след покупката: 825,00 € · „Почивка на море“ се забавя с около 70 дни</small><div style="margin-top:8px;display:flex;gap:8px"><span class="btn ghost">Купено</span><span class="btn ghost">Премахни</span></div></div>
<div class="r" style="height:auto;padding:12px 14px;display:block"><div style="display:flex;justify-content:space-between"><b>Слушалки</b><b>180,00 €</b></div><small style="color:var(--expense)">Надвишава бюджета за „Пазаруване“ с 50,00 €</small><div style="margin-top:8px;display:flex;gap:8px"><span class="btn ghost">Купено</span><span class="btn ghost">Премахни</span></div></div></div>
<div class="note">Формата за ново желание е затворена по подразбиране и се отваря от бутона.</div>'''
    m = phone('<h1 class="page">Цели</h1>' + tabs + wl, 'more')
    d = desk('<h1 class="page">Цели</h1>' + tabs.replace('class="tabs"','class="tabs" style="max-width:520px"') + '<div style="max-width:760px">' + wl + '</div>', 'goals')
    return m, d

def txrow(c, n, s, a, cl):
    return f'<div class="r"><div class="l"><i class="cdot" style="background:{c}"></i><div>{n}{f"<small>{s}</small>" if s else ""}</div></div><span class="{cl}">{a}</span></div>'


def txday(label, rows, total='', stuck=False):
    """A slim day header (24 px) and the day's rows (48 px each). The total only with 2 or more."""
    shown = total if len(rows) >= 2 else ''
    return f'<div class="dh{" stuck" if stuck else ""}"><span>{label}</span><span>{shown}</span></div>' + ''.join(txrow(*r) for r in rows)


def transactions():
    def day(label, total, rows, stuck=False):
        return txday(label, rows, total, stuck)
    head = '''<div style="display:flex;justify-content:space-between;align-items:center"><h1 class="page">Транзакции</h1><span class="sq">⋯</span></div>
<div class="search"><div class="in">🔍 Търсене по бележка, категория или сума</div><span class="sq">⚲</span></div>'''
    lst = (day('Вчера','1 · −95,00 €',[('#c05621','Храна','Вечеря','−95,00 €','neg')], True)
           + day('Понеделник, 21 дек','1 · −35,00 €',[('#c05621','Храна','','−35,00 €','neg')])
           + day('Петък, 18 дек','1 · +380,00 €',[('#38a169','Свободна практика','','+380,00 €','pos')])
           + day('Понеделник, 14 дек','1 · −120,00 €',[('#b83280','Пазаруване','','−120,00 €','neg')])
           + day('Събота, 12 дек','1 · −48,00 €',[('#c05621','Храна','','−48,00 €','neg')])
           + day('Вторник, 1 дек','2 транзакции · +1750,00 €',[('#2f855a','Заплата','Заплата','+2400,00 €','pos'),('#9b2c2c','Наем','Наем','−650,00 €','neg')]))
    lst = '<div class="txlist">' + lst + '</div>'
    note = '<div class="note">Един непрекъснат списък: тънък заглавен ред за деня (24 px, залепва при превъртане) и ред от 48 px на транзакция. Сборът за деня се показва само при 2 или повече транзакции. „⋯“ съдържа „Експорт на транзакции (CSV)“. Добавяне: „+“ долу.</div>'
    m = phone(head + lst + note, 'tx')
    d = desk(head.replace('<span class="sq">⋯</span>','<span style="display:flex;gap:8px"><span class="btn primary">+ Добави транзакция</span><span class="sq">⋯</span></span>') + '<div style="max-width:900px">' + lst + note + '</div>', 'tx')
    return m, d

CATS = [('#c05621', 'Храна', '−24,00 €'), ('#2b6cb0', 'Транспорт', '−12,00 €'), ('#b83280', 'Пазаруване', '−48,00 €'),
        ('#6b46c1', 'Битови сметки', '−95,00 €'), ('#38a169', 'Свободна практика', '+380,00 €')]
DAYS = ['Понеделник', 'Вторник', 'Сряда', 'Четвъртък', 'Петък', 'Събота', 'Неделя']


def month(per_day):
    """A month of 25 transactions; per_day lists how many fall on each day, newest first."""
    out, n = [], 0
    for i, k in enumerate(per_day):
        rows = []
        for _ in range(k):
            c, name, a = CATS[n % len(CATS)]
            rows.append((c, name, 'Бележка' if n % 3 == 0 else '', a, 'pos' if a.startswith('+') else 'neg'))
            n += 1
        total = f'{k} транзакции · −{37 * k},00 €'
        out.append(txday(f'{DAYS[(30 - i) % 7]}, {30 - i} ное', rows, total))
    assert n == 25, n
    return out


def measured(per_day, label):
    body = f'<div class="txlist" data-month="{label}">' + ''.join(month(per_day)) + '</div>'
    return phone('<h1 class="page">Транзакции</h1>' + body, 'tx')


screens = [('Табло (начало)', home()), ('Анализи: хъб', insights_hub()), ('Анализ: Категории', analysis_page()),
           ('Домакинство: хъб', household()), ('Цели: раздел „Желания“', goals()), ('Транзакции', transactions())]
html = [f'<!DOCTYPE html><html lang="bg"><head><meta charset="utf-8"><title>Epic 17 wireframes</title><style>{CSS}</style></head><body>',
        '<div class="intro"><h1>Epic 17: една тема на страница. Wireframes</h1><p>Средна детайлност, в палитрата на Quiet Ledger. Стойностите са от одита (примерен акаунт). Телефон 430 px, компютър 1440 px. Жълтите бележки обясняват, не са част от екрана.</p></div>']
for i, (name, (m, d)) in enumerate(screens):
    html.append(f'<div class="row" id="s{i}"><div><div class="label">{name}: телефон</div><div id="m{i}">{m}</div></div><div><div class="label">{name}: компютър</div><div id="d{i}">{d}</div></div></div>')
# Measured by render.cjs: 25 transactions, a sparse month (one a day) and a dense one (in 8 days).
sparse, dense = [1] * 25, [5, 4, 4, 3, 3, 2, 2, 2]
html.append('<div class="row">'
            f'<div><div class="label">Транзакции, рядък месец: 25 транзакции в 25 дни</div><div id="tx-sparse">{measured(sparse, "sparse")}</div></div>'
            f'<div><div class="label">Транзакции, гъст месец: 25 транзакции в 8 дни</div><div id="tx-dense">{measured(dense, "dense")}</div></div></div>')
html.append('</body></html>')
open(OUT, 'w', encoding='utf-8', newline='\n').write('\n'.join(html))
print('written', OUT)
