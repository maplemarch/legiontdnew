/* build-units.js — สร้าง assets/data/units.json ใหม่จากไฟล์ที่แตกออกมาจากแมพ
 *
 * วิธีใช้:
 *   1) แตกแมพ .w3x ด้วย MPQ Editor ลงโฟลเดอร์ (ค่าเริ่มต้น w3x/Work ซึ่งอยู่ใน .gitignore)
 *   2) node tools/build-units.js [โฟลเดอร์ที่แตกไว้]
 *   3) node tools/bust-cache.js
 *
 * แมพที่ผ่าน optimizer จะไม่มี war3map.w3u แต่ข้อมูลยูนิตถูกแปลงไปอยู่ใน Units\*.slk และ *Strings.txt
 * สคริปต์นี้อ่านจากไฟล์เหล่านั้น แล้วอัปเดตเฉพาะยูนิตที่เว็บมีอยู่แล้ว
 * ค่าที่เว็บกำหนดเอง (stage, base, skin, ไอคอนที่มีอยู่แล้ว) คงไว้ตามเดิม ส่วน tier อ่านจากกลุ่มสุ่มในสคริปต์
 */

const fs = require('fs');
const path = require('path');
const { firstLevel, clean, num, cap, iconResolver, loadMap, damageOf } = require('./lib/w3');

const ROOT = process.cwd();
const SRC = path.resolve(process.argv[2] || 'w3x/Work');
const OUT = path.join(ROOT, 'assets/data/units.json');
const iconFor = iconResolver(path.join(ROOT, 'assets/img/units'));

/* ── โหลดข้อมูลจากแมพ ── */
const { balance, weapons, abilities, unitStr, abilStr } = loadMap(SRC);
const old = JSON.parse(fs.readFileSync(OUT, 'utf8'));

// เพิ่มร่างอัปเกรดที่แมพมีแต่เว็บยังไม่มี (เช่น Tuskarr Chieftain) ไล่จากช่อง Upgrade ของยูนิตที่เว็บมีอยู่แล้ว
const report0 = [];
for (let i = 0; i < old.length; i++) {
    for (const id of (unitStr[old[i].id]?.Upgrade || '').split(',').map((x) => x.trim())) {
        if (!/^\w{4}$/.test(id) || !balance[id] || old.some((u) => u.id === id)) continue;
        old.push({ id, base: false, skin: false, stage: (old[i].stage || 1) + 1, skills: [], up: [], from: [] });
        report0.push(`${id} ${clean(unitStr[id]?.Name)}`);
    }
}

// ความสามารถที่ติดอยู่กับยูนิตเกือบทุกตัว เช่น Sell เป็นระบบของแมพ ไม่ใช่สกิลเฉพาะตัว ไม่ต้องแสดง
const abilCount = {};
// ฮีโร่เก็บสกิลไว้ใน heroAbilList แยกจาก abilList ต้องอ่านทั้งสองช่อง
const abilsOf = (id) => [abilities[id]?.abilList, abilities[id]?.heroAbilList].join(',').split(',').map((s) => s.trim()).filter((s) => s && s !== '_');
for (const u of old) for (const a of new Set(abilsOf(u.id))) abilCount[a] = (abilCount[a] || 0) + 1;
const common = new Set(Object.keys(abilCount).filter((a) => abilCount[a] > old.length * 0.5));
const report = { updated: 0, changed: [], removed: [], missingIcons: new Set() };

function skillsOf(id, prev) {
    const list = abilsOf(id);
    const out = [];
    for (const a of list) {
        const s = abilStr[a];
        if (!s || common.has(a)) continue;
        const name = clean(s.Name || s.Tip);
        const desc = clean(s.Ubertip || s.Researchubertip);
        if (!name || !desc) continue; // ความสามารถซ่อน เช่น ตัวนับหรือบัฟระบบ ไม่มีคำอธิบาย ไม่ต้องแสดง
        if (out.some((o) => o.name === name)) continue; // บางยูนิตใส่สกิลชื่อเดียวกันซ้ำสองช่อง
        let icon = iconFor(s.Art || s.ResearchArt);
        if (!icon) {
            icon = prev.find((p) => p.name === name)?.icon || '';
            if (!icon) report.missingIcons.add(path.win32.basename(firstLevel(s.Art || '')));
        }
        out.push({ name, desc, icon });
    }
    return out;
}

const next = [];
for (const u of old) {
    const b = balance[u.id];
    if (!b) { report.removed.push(`${u.id} ${u.name}`); continue; }
    const w = weapons[u.id] || {};
    const s = unitStr[u.id] || {};

    const n = {
        ...u,
        name: clean(s.Name) || u.name,
        tip: clean(s.Tip) || u.tip,
        desc: clean(s.Ubertip) || u.desc,
        cost: num(b.goldcost),
        wood: +b.lumbercost > 0 ? String(+b.lumbercost) : undefined,
        food: String(+(b.fused || 0)),
        hp: num(b.HP),
        // มานา: สูงสุด / ตอนเกิด / ฟื้นต่อวิ (ยูนิตไม่มีมานา = ค่าว่าง)
        mana: +b.manaN > 0 ? String(+b.manaN) : '',
        mana0: +b.manaN > 0 ? String(+b.mana0 || 0) : '',
        manaRegen: +b.manaN > 0 && +b.regenMana > 0 ? String(+b.regenMana) : '',
        level: num(b.level) || u.level,
        dmg: damageOf(w),
        speed: num(w.cool1),
        range: num(w.rangeN1),
        armor: num(b.def),
        atk: cap(w.atkType1),
        def: b.defType || u.def,
        icon: u.icon || iconFor(s.Art),
        skills: skillsOf(u.id, u.skills),
        up: firstLevel(s.Upgrade) ? s.Upgrade.split(',').map((x) => x.trim()).filter(Boolean) : u.up,
    };

    const diff = ['cost', 'hp', 'dmg', 'speed', 'range'].filter((k) => String(u[k]) !== String(n[k]));
    if (diff.length) report.changed.push(`${n.name}: ` + diff.map((k) => `${k} ${u[k] || '-'}→${n[k] || '-'}`).join(', '));
    next.push(n);
    report.updated++;
}

// ลิงก์อัปเกรด: ตัดรหัสที่ไม่มีในเว็บทิ้ง แล้วสร้าง "อัปเกรดมาจาก" ใหม่จากลิงก์ขาไป
const ids = new Set(next.map((u) => u.id));
for (const u of next) { u.up = u.up.filter((x) => ids.has(x)); u.from = []; }
for (const u of next) for (const x of u.up) next.find((v) => v.id === x).from.push(u.id);

/* Tier ในเกม = ช่องสุ่ม 1-6 ของโหมด PR อ่านจากกลุ่มสุ่มใน POOL_FUNC ของสคริปต์ (MB = Tier 1 ... WB = Tier 6)
   ร่างอัปเกรดใช้ Tier เดียวกับร่างแรกของสาย · ส่วนขั้นอัปเกรด (ร่างแรก = 1) เก็บใน stage
   ถ้าแมพเวอร์ชันใหม่เปลี่ยนชื่อฟังก์ชัน ให้แก้ POOL_FUNC */
const POOL_FUNC = 'QZE';
const POOLS = ['MB', 'QB', 'SB', 'TB', 'UB', 'WB'];
const jassFile = [path.join(SRC, 'Scripts/war3map.j'), path.join(SRC, 'war3map.j')].find(fs.existsSync);
if (!jassFile) throw new Error('ไม่เจอ war3map.j');
const J = fs.readFileSync(jassFile, 'latin1');
const at = J.indexOf(`function ${POOL_FUNC} takes`);
if (at < 0) throw new Error('หาในสคริปต์ไม่เจอ: ' + POOL_FUNC);
const poolBody = J.slice(at, J.indexOf('endfunction', at));
const poolTier = {};
POOLS.forEach((arr, i) => {
    for (const m of poolBody.matchAll(new RegExp(`set ${arr}\\[EE\\]='(\\w{4})'`, 'g'))) poolTier[m[1]] = i + 1;
});

const byId = new Map(next.map((u) => [u.id, u]));
const rollTier = (u, seen = new Set()) => {
    if (poolTier[u.id]) return poolTier[u.id];
    for (const f of u.from) {
        if (seen.has(f)) continue;
        seen.add(f);
        const t = rollTier(byId.get(f), seen);
        if (t) return t;
    }
    return 0;
};
for (const u of next) { u.stage = u.stage ?? u.tier; }
for (const u of next) u.tier = rollTier(u);

// Altar of Heroes ไม่อยู่ในกลุ่มสุ่ม เกมให้ทุกคนตอนเริ่ม (สร้างได้ 1 หลัง) ตัวมันกับฮีโร่ที่สร้างจากมันจัดเป็นกลุ่ม 'hero'
const HERO_ROOT = 'h996';
const heroLine = (u, seen = new Set()) => u.id === HERO_ROOT
    || u.from.some((f) => !seen.has(f) && seen.add(f) && heroLine(byId.get(f), seen));
for (const u of next) if (!u.tier && heroLine(u)) u.tier = 'hero';
// มังกร: ไม่อยู่ในช่องสุ่ม Tier แต่สุ่มขายในช่องที่ 7 (LTD_DragonSlotRoll) ตัวมันกับร่างอัปเกรดจัดเป็นกลุ่ม 'dragon'
const slotAt = J.indexOf('function LTD_DragonSlotRoll');
const DRAGON_ROOTS = slotAt < 0 ? [] : [...J.slice(slotAt, J.indexOf('endfunction', slotAt)).matchAll(/set ltdT='(\w{4})'/g)].map((m) => m[1]);
const dragonLine = (u, seen = new Set()) => DRAGON_ROOTS.includes(u.id)
    || u.from.some((f) => !seen.has(f) && seen.add(f) && dragonLine(byId.get(f), seen));
for (const u of next) if (!u.tier && dragonLine(u)) u.tier = 'dragon';
const noTier = next.filter((u) => !u.tier).map((u) => u.name);

fs.writeFileSync(OUT, JSON.stringify(next));

console.log(`อัปเดต ${report.updated} ยูนิต`);
if (report0.length) console.log(`เพิ่มร่างอัปเกรดใหม่ ${report0.length}: ${report0.join(', ')}`);
console.log(`ค่าต่างจากเดิม ${report.changed.length} ยูนิต`);
console.log(`Tier 1-6: ${POOLS.map((_, i) => next.filter((u) => u.base && u.tier === i + 1).length).join(' ')} ร่างแรก · Hero ${next.filter((u) => u.tier === 'hero').length} · Dragon ${next.filter((u) => u.tier === 'dragon').length} · ไม่มี Tier: ${noTier.join(', ') || '-'}`);
report.changed.slice(0, 40).forEach((c) => console.log('  ' + c));
if (report.removed.length) console.log(`ไม่มีในแมพแล้ว ถอดออก ${report.removed.length}: ${report.removed.join(', ')}`);
if (report.missingIcons.size) console.log(`ไอคอนสกิลที่ยังไม่มีรูป ${report.missingIcons.size}: ${[...report.missingIcons].join(', ')}`);
