#!/usr/bin/env node
// 校验 News/data/news.yml 的格式与必填字段（YAML 版）。
// 由 GitHub Actions 在部署前调用；本地也可 `node .github/scripts/validate-news.js` 自查。
// 退出码非 0 会让部署中断，避免格式错误的新闻被发布上线。
//
// 设计取向：对新手友好、报错要“说人话”。
//   - 不需要 JSON 那种逗号，因此不会出现“少个逗号整份报废”；
//   - 但会专门检查新手最容易犯的错：中文冒号“：”、冒号后没空格、Tab 缩进、
//     日期格式不对、图片路径不存在。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');       // 仓库根（ToGithub）
const DATA_FILE = path.join(ROOT, 'News', 'data', 'news.yml');
const PHOTO_BASE = path.join(ROOT, 'News');             // photos 路径相对 News/

const KNOWN_KEYS = ['date', 'title', 'desc', 'note', 'action', 'text', 'href', 'photos', 'updated', 'items'];

const errors = [];
const warnings = [];

function fail(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }

// ---------------- 读取 ----------------
let raw;
try {
    raw = fs.readFileSync(DATA_FILE, 'utf8');
} catch (e) {
    console.error('✖ 找不到 News/data/news.yml：' + e.message);
    process.exit(1);
}

// 去掉 BOM（网页编辑器有时会加）
if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);

const lines = raw.replace(/\r\n?/g, '\n').split('\n');

// ---------------- 逐行做“新手易错点”检查 ----------------
lines.forEach(function (line, i) {
    const no = i + 1;
    const trimmed = line.trim();
    if (!trimmed || trimmed.charAt(0) === '#') return;

    // 制表符缩进（YAML 不允许 Tab）
    if (/^\t/.test(line)) {
        fail('第 ' + no + ' 行：缩进用了 Tab，请改用空格（每条 2 格，action 下的字段 4 格）。');
    }

    // 在行内【任意位置】找“已知字段名 + 冒号”，不要求它出现在行首 ——
    // 中文冒号一律用 \uFF1A 转义，避免源码编码把全角字符弄坏。
    const re = /\b(date|title|desc|note|action|text|href|photos|updated|items)[ \t]*(:|\uFF1A)([ \t]*)/g;
    let m;
    while ((m = re.exec(trimmed)) !== null) {
        const key = m[1];
        const colon = m[2];
        const spaces = m[3];
        const rest = trimmed.slice(re.lastIndex);

        if (colon === '\uFF1A') {
            fail('第 ' + no + ' 行：字段 "' + key + '" 用了中文冒号"："，请改成英文冒号 ":"。');
            continue;
        }
        // 有值却缺空格：YAML 会把 "title:标题" 整体当键，取不到值
        if (rest !== '' && spaces === '') {
            fail('第 ' + no + ' 行：字段 "' + key + '" 的冒号后面缺一个空格，应写成 "' +
                 key + ': ' + rest.slice(0, 12) + '…"');
        }
    }
});

// ---------------- 解析（优先 js-yaml，回退到内置极简解析） ----------------
function tryRequire(name) {
    try { return require(name); } catch (e) { return null; }
}

// 内置解析：与 News/news-yaml.js 的容错行为保持一致，
// 保证“本地校验通过 = 线上页面读得出来”。
function parseFallback() {
    const items = [];
    let cur = null, parentKey = null, parentIndent = -1;

    function unquote(v) {
        v = v.trim();
        if (v.length >= 2) {
            const f = v.charAt(0), l = v.charAt(v.length - 1);
            if ('"“”\''.indexOf(f) >= 0 && '"“”\''.indexOf(l) >= 0) v = v.slice(1, -1);
        }
        return v.replace(/\\n/g, '\n');
    }

    lines.forEach(function (rawLine) {
        const line = rawLine.replace(/\s+$/, '');
        const trimmed = line.trim();
        if (!trimmed || trimmed.charAt(0) === '#') return;

        let indent = line.length - line.replace(/^\s+/, '').length;
        let t = trimmed;
        if (/^-\s+/.test(t)) {
            cur = {};
            items.push(cur);
            parentKey = null; parentIndent = -1;
            t = t.replace(/^-\s+/, '');
            indent += 2;
        }
        if (!cur) return;

        const m = t.match(/^\s*([^:\uFF1A]+)\s*[:\uFF1A]\s*(.*)$/);
        if (!m) return;
        const key = m[1].trim(), value = m[2];

        if (parentKey && indent > parentIndent) {
            cur[parentKey][key] = unquote(value);
            return;
        }
        parentKey = null;

        if (value.trim() === '') {
            cur[key] = {};
            parentKey = key; parentIndent = indent;
            return;
        }
        if (key === 'photos') {
            cur[key] = value.replace(/^\[/, '').replace(/\]$/, '')
                .split(/[,，]/).map(unquote).filter(Boolean);
        } else {
            cur[key] = unquote(value);
        }
    });
    return { items: items };
}

const yamlLib = tryRequire('js-yaml');
let data = null;
let usedJsYaml = false;
if (yamlLib) {
    try {
        data = yamlLib.load(raw);
        usedJsYaml = true;
    } catch (e) {
        // js-yaml 严格报错：直接转成可读提示
        fail('YAML 语法错误：' + e.message.replace(/\n/g, ' '));
        data = null;
    }
}
if (!data) {
    try {
        data = parseFallback();
    } catch (e) {
        console.error('✖ 无法解析 News/data/news.yml：' + e.message);
        process.exit(1);
    }
}

// ---------------- 结构与字段校验 ----------------
if (!data || typeof data !== 'object') {
    fail('根节点必须是一个对象（顶层应有 items:）');
} else if (!Array.isArray(data.items)) {
    fail('缺少 items 列表（应以 "items:" 开头，下面每条形如 "  - date: …"）');
} else {
    data.items.forEach(function (item, idx) {
        const at = 'items[' + idx + ']' + (item && item.title ? '（' + item.title + '）' : '');

        if (!item || typeof item !== 'object') { fail(at + ' 必须是一个条目对象'); return; }

        ['date', 'title', 'desc'].forEach(function (k) {
            if (item[k] == null || String(item[k]).trim() === '') {
                fail(at + ' 缺少必填字段 "' + k + '"');
            }
        });

        if (item.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(item.date).trim())) {
            fail(at + '.date 格式应为 YYYY-MM-DD，实际为 "' + item.date + '"');
        }

        if (item.note !== undefined && item.note !== null && typeof item.note !== 'string') {
            fail(at + '.note 必须是字符串');
        }

        if (item.action !== undefined && item.action !== null) {
            if (typeof item.action !== 'object' || Array.isArray(item.action)) {
                fail(at + '.action 应缩进四格、写成 text / href 两行');
            } else if (item.action.href == null || String(item.action.href).trim() === '') {
                fail(at + '.action 缺少 href（跳转地址）');
            }
        }

        if (item.photos !== undefined && item.photos !== null) {
            if (!Array.isArray(item.photos)) {
                fail(at + '.photos 应写成 ["photos/01.jpg", "photos/02.jpg"]');
            } else {
                item.photos.forEach(function (p, j) {
                    const pAt = at + '.photos[' + j + ']';
                    p = String(p).trim();
                    if (!p) { fail(pAt + ' 不能为空'); return; }
                    const abs = path.join(PHOTO_BASE, p);
                    if (!fs.existsSync(abs)) {
                        fail(pAt + ' 指向的图片不存在：News/' + p);
                    }
                });
            }
        }
    });
}

// ---------------- 输出 ----------------
if (warnings.length) {
    console.warn('⚠ 有 ' + warnings.length + ' 处提醒（不影响部署）：');
    warnings.forEach(function (w) { console.warn('  - ' + w); });
}

if (errors.length) {
    console.error('✖ news.yml 校验未通过，共 ' + errors.length + ' 处问题：');
    errors.forEach(function (e) { console.error('  - ' + e); });
    console.error('\n对照 News/data/news.yml 顶部的注释，或看 data/新闻添加的说明.md 修改后重试。');
    process.exit(1);
}

console.log('✔ news.yml 校验通过，共 ' + data.items.length + ' 条动态' +
            (usedJsYaml ? '（js-yaml 严格解析）' : '（内置解析器）') + '。');
