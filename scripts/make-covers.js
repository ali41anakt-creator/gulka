// Draws CleanLink's own flat service covers (no photos, no AI, no gradients).
// Run: node scripts/make-covers.js  → writes public/assets/covers/*.svg and public/assets/welcome.svg
const fs = require('node:fs');
const path = require('node:path');

const C = {
  ink: '#142b4b', blue: '#2875ee', deep: '#144ab7', sky: '#b9eaff',
  pale: '#e0eeff', paper: '#f4f8ff', lemon: '#f7df72', white: '#ffffff', line: '#c9dcf5',
};

// Brand sparkle from the CleanLink mark.
const spark = (x, y, r = 14, fill = C.sky) =>
  `<path d="M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28}Z" fill="${fill}"/>`;

const frame = (body, bg = C.paper) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320" width="480" height="320">
<rect width="480" height="320" fill="${bg}"/>
<circle cx="400" cy="70" r="120" fill="${C.pale}"/>
<rect x="0" y="262" width="480" height="58" fill="${C.pale}"/>
<rect x="0" y="262" width="480" height="4" fill="${C.line}"/>
${body}
<g transform="translate(20 20)"><rect width="34" height="34" rx="11" fill="${C.blue}"/><path d="M9 18 17 10l8 8v8H9Z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></g>
</svg>
`;

const covers = {
  studio: frame(`
<rect x="250" y="70" width="150" height="110" rx="10" fill="${C.white}" stroke="${C.ink}" stroke-width="5"/>
<path d="M325 70v110M250 125h150" stroke="${C.ink}" stroke-width="5"/>
<rect x="70" y="170" width="220" height="70" rx="22" fill="${C.blue}"/>
<rect x="90" y="150" width="180" height="50" rx="18" fill="${C.deep}"/>
<rect x="56" y="180" width="34" height="62" rx="14" fill="${C.deep}"/>
<rect x="270" y="180" width="34" height="62" rx="14" fill="${C.deep}"/>
<rect x="85" y="240" width="10" height="22" fill="${C.ink}"/><rect x="265" y="240" width="10" height="22" fill="${C.ink}"/>
<rect x="120" y="160" width="46" height="34" rx="10" fill="${C.lemon}"/>
<path d="M380 262V200" stroke="${C.ink}" stroke-width="5"/><path d="M356 200h48l-10-38h-28Z" fill="${C.lemon}"/>
${spark(205, 100, 16)}${spark(440, 220, 10, C.lemon)}`),

  floor: frame(`
<path d="M40 286h170M240 300h200M120 306h90" stroke="${C.white}" stroke-width="6" stroke-linecap="round"/>
<path d="M300 40 L210 250" stroke="${C.ink}" stroke-width="8" stroke-linecap="round"/>
<path d="M160 244h110l10 22H150Z" fill="${C.blue}"/>
<path d="M156 266h128" stroke="${C.deep}" stroke-width="8" stroke-linecap="round"/>
<path d="M320 180h90l-10 82h-70Z" fill="${C.lemon}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>
<path d="M322 180c0-40 86-40 86 0" fill="none" stroke="${C.ink}" stroke-width="5"/>
<ellipse cx="365" cy="180" rx="43" ry="8" fill="${C.sky}"/>
${spark(100, 220, 18)}${spark(130, 170, 10)}${spark(420, 120, 12, C.blue)}`),

  lounge: frame(`
<rect x="130" y="120" width="170" height="90" rx="30" fill="${C.blue}"/>
<rect x="110" y="170" width="210" height="70" rx="24" fill="${C.deep}"/>
<rect x="95" y="160" width="40" height="80" rx="18" fill="${C.blue}"/>
<rect x="295" y="160" width="40" height="80" rx="18" fill="${C.blue}"/>
<rect x="135" y="240" width="10" height="22" fill="${C.ink}"/><rect x="285" y="240" width="10" height="22" fill="${C.ink}"/>
<rect x="370" y="210" width="56" height="52" rx="8" fill="${C.ink}"/>
<path d="M398 210c-30-40-30-80 0-110 30 30 30 70 0 110Z" fill="#3b9c6b"/>
<path d="M398 210c-50-20-60-50-50-80 30 10 50 40 50 80Z" fill="#2f8a5c"/>
<g transform="translate(200 60)"><circle r="30" fill="${C.lemon}"/><text y="8" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="22" fill="${C.ink}">VIP</text></g>
${spark(80, 110, 14)}${spark(440, 60, 10, C.white)}`),

  dust: frame(`
<rect x="70" y="80" width="200" height="12" rx="4" fill="${C.ink}"/>
<rect x="70" y="160" width="200" height="12" rx="4" fill="${C.ink}"/>
<rect x="90" y="40" width="30" height="40" rx="4" fill="${C.blue}"/><rect x="126" y="50" width="24" height="30" rx="4" fill="${C.lemon}"/><rect x="156" y="34" width="22" height="46" rx="4" fill="${C.deep}"/>
<circle cx="230" cy="135" r="25" fill="${C.sky}"/><rect x="95" y="120" width="70" height="40" rx="6" fill="${C.white}" stroke="${C.ink}" stroke-width="4"/>
<path d="M330 150h50v112h-50Z" fill="${C.blue}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>
<path d="M340 150v-30h36l14 14h-16v16" fill="${C.ink}"/>
<rect x="340" y="185" width="30" height="40" rx="4" fill="${C.white}"/>
<path d="M290 110l-30-10M292 126l-34 2M290 142l-30 12" stroke="${C.sky}" stroke-width="5" stroke-linecap="round"/>
<path d="M180 230c30-20 70-20 100 0l-10 32h-80Z" fill="${C.lemon}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/>
${spark(420, 110, 14)}${spark(110, 220, 12, C.blue)}`),

  kitchen: frame(`
<rect x="60" y="170" width="360" height="92" rx="6" fill="${C.white}" stroke="${C.ink}" stroke-width="5"/>
<path d="M180 170v92M300 170v92" stroke="${C.ink}" stroke-width="5"/>
<circle cx="160" cy="210" r="4" fill="${C.ink}"/><circle cx="280" cy="210" r="4" fill="${C.ink}"/>
<rect x="50" y="158" width="380" height="14" rx="4" fill="${C.blue}"/>
<ellipse cx="240" cy="150" rx="46" ry="8" fill="${C.ink}"/>
<path d="M200 150v-28h80v28" fill="${C.deep}"/><path d="M280 132h34" stroke="${C.ink}" stroke-width="7" stroke-linecap="round"/>
<rect x="340" y="110" width="40" height="48" rx="8" fill="${C.lemon}" stroke="${C.ink}" stroke-width="4"/>
<rect x="60" y="50" width="120" height="70" rx="6" fill="${C.sky}" stroke="${C.ink}" stroke-width="5"/>
${spark(240, 92, 16)}${spark(110, 140, 10, C.blue)}${spark(420, 70, 12, C.white)}`),

  bath: frame(`
<g fill="${C.white}" stroke="${C.line}" stroke-width="3">
<rect x="70" y="40" width="60" height="60"/><rect x="130" y="40" width="60" height="60"/><rect x="190" y="40" width="60" height="60"/><rect x="250" y="40" width="60" height="60"/>
<rect x="70" y="100" width="60" height="60"/><rect x="130" y="100" width="60" height="60"/><rect x="190" y="100" width="60" height="60"/><rect x="250" y="100" width="60" height="60"/>
</g>
<path d="M60 170h300v20c0 40-30 62-70 62H130c-40 0-70-22-70-62Z" fill="${C.blue}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>
<rect x="50" y="160" width="320" height="16" rx="8" fill="${C.ink}"/>
<path d="M100 252l-8 12M320 252l8 12" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/>
<circle cx="140" cy="150" r="20" fill="${C.white}"/><circle cx="170" cy="140" r="14" fill="${C.white}"/><circle cx="196" cy="152" r="16" fill="${C.white}"/><circle cx="260" cy="146" r="12" fill="${C.white}"/>
<path d="M330 160V80h30" fill="none" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/><rect x="352" y="70" width="34" height="18" rx="6" fill="${C.ink}"/>
<rect x="400" y="200" width="44" height="62" rx="8" fill="${C.lemon}" stroke="${C.ink}" stroke-width="4"/>
${spark(420, 140, 14)}${spark(110, 210, 10, C.white)}`),

  move: frame(`
<rect x="60" y="170" width="110" height="92" fill="${C.lemon}" stroke="${C.ink}" stroke-width="5"/>
<path d="M60 200h110M115 170v30" stroke="${C.ink}" stroke-width="4"/>
<rect x="90" y="100" width="80" height="70" fill="#f2c94c" stroke="${C.ink}" stroke-width="5"/>
<path d="M90 125h80" stroke="${C.ink}" stroke-width="4"/>
<rect x="180" y="200" width="80" height="62" fill="${C.lemon}" stroke="${C.ink}" stroke-width="5"/>
<path d="M330 50h90v34h-90Z" fill="${C.blue}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>
<path d="M375 84v30h-40v148" fill="none" stroke="${C.ink}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>
<path d="M280 262c20-30 60-30 80 0" fill="${C.sky}"/>
<rect x="290" y="120" width="34" height="80" rx="6" fill="${C.white}" stroke="${C.ink}" stroke-width="4"/>
${spark(230, 120, 16)}${spark(440, 200, 12, C.blue)}`),

  office: frame(`
<rect x="90" y="190" width="300" height="14" rx="4" fill="${C.ink}"/>
<path d="M110 204v58M370 204v58" stroke="${C.ink}" stroke-width="8"/>
<rect x="160" y="90" width="150" height="92" rx="8" fill="${C.ink}"/>
<rect x="170" y="100" width="130" height="70" rx="4" fill="${C.sky}"/>
<path d="M190 150l25-25 20 18 25-28 20 20" fill="none" stroke="${C.blue}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>
<path d="M225 182h20v8h-20Z" fill="${C.ink}"/>
<rect x="320" y="150" width="36" height="40" rx="6" fill="${C.lemon}" stroke="${C.ink}" stroke-width="4"/>
<rect x="400" y="150" width="50" height="66" rx="14" fill="${C.blue}"/><path d="M425 216v46M405 262h40" stroke="${C.ink}" stroke-width="6"/>
${spark(110, 120, 16)}${spark(370, 90, 10, C.blue)}`),

  windows: frame(`
<rect x="80" y="40" width="240" height="210" rx="8" fill="${C.sky}" stroke="${C.ink}" stroke-width="7"/>
<path d="M200 40v210M80 145h240" stroke="${C.ink}" stroke-width="7"/>
<path d="M110 80l40-30M110 110l70-50M230 180l40-30M230 210l70-50" stroke="${C.white}" stroke-width="7" stroke-linecap="round"/>
<rect x="64" y="250" width="272" height="12" rx="4" fill="${C.ink}"/>
<path d="M360 110h80" stroke="${C.ink}" stroke-width="10" stroke-linecap="round"/>
<rect x="395" y="110" width="12" height="110" rx="4" fill="${C.blue}"/>
<path d="M352 104h96" stroke="${C.lemon}" stroke-width="8" stroke-linecap="round"/>
${spark(260, 90, 16, C.white)}${spark(140, 200, 12, C.white)}${spark(430, 250, 12)}`),
};

const welcome = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 200" width="600" height="200">
<rect width="600" height="200" fill="${C.pale}"/>
<circle cx="520" cy="40" r="110" fill="${C.sky}"/>
<rect x="0" y="160" width="600" height="40" fill="${C.line}"/>
<rect x="40" y="40" width="110" height="90" rx="6" fill="${C.white}" stroke="${C.ink}" stroke-width="5"/><path d="M95 40v90M40 85h110" stroke="${C.ink}" stroke-width="5"/>
<rect x="190" y="105" width="190" height="55" rx="18" fill="${C.blue}"/><rect x="206" y="84" width="158" height="42" rx="14" fill="${C.deep}"/>
<rect x="230" y="92" width="40" height="28" rx="8" fill="${C.lemon}"/>
<path d="M470 40 L420 158" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/><path d="M392 152h66l6 12h-78Z" fill="${C.lemon}" stroke="${C.ink}" stroke-width="3"/>
<path d="M520 120h50l-6 40h-38Z" fill="${C.white}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/>
${spark(300, 50, 16, C.white)}${spark(170, 60, 10, C.blue)}${spark(560, 100, 10, C.white)}
</svg>
`;

const out = path.join(__dirname, '..', 'public', 'assets');
fs.mkdirSync(path.join(out, 'covers'), { recursive: true });
for (const [name, svg] of Object.entries(covers)) fs.writeFileSync(path.join(out, 'covers', name + '.svg'), svg);
fs.writeFileSync(path.join(out, 'welcome.svg'), welcome);
console.log('Covers written:', Object.keys(covers).join(', '), '+ welcome');
