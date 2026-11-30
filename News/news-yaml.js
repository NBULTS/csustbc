/**
 * News/data/news.yml 的极简 YAML 子集解析器（零依赖、可直接内联进页面）。
 *
 * 只支持本项目实际用到的写法，故意做得“宽容”，让新人不至于因为标点细节把整页写崩：
 *   - 条目列表：  - date: "2026-11-30"   （两个空格 + 减号 + 空格）
 *   - 键值对：    title: "标题"           （冒号后面写值；冒号前后空格可有可无）
 *   - 嵌套对象：  action: 换行后缩进 4 个空格再写 text / href
 *   - 行内数组：  photos: ["photos/01.jpg", "photos/02.jpg"]
 *   - 多行文本：  desc: 第一行\n第二行      （用 \n 表示换行）
 *
 * 宽容处理：
 *   - 中文冒号“：”自动当成英文冒号；
 *   - 中文引号“”‘’ 自动换成 " 并去掉；
 *   - 数组里的中文逗号“，”自动当成英文逗号；
 *   - 注释行（# 开头）与空行忽略。
 *
 * 解析结果：[{ date, title, desc, note?, action?: {text, href}, photos?: [] }]
 */
(function (global) {
    'use strict';

    // 若存在全局 js-yaml，则优先用它（更严格的 YAML 语义）
    function hasJsYaml() {
        return global.jsyaml && typeof global.jsyaml.load === 'function';
    }

    // 去掉包裹的引号（支持英文 / 中文引号），并还原 \n
    function unquote(v) {
        v = v.trim();
        var first = v.charAt(0);
        if ((first === '"' || first === '“' || first === '”' || first === '\'') &&
            v.length >= 2) {
            var last = v.charAt(v.length - 1);
            if (last === '"' || last === '“' || last === '”' || last === '\'') {
                v = v.slice(1, -1);
            }
        }
        return v.replace(/\\n/g, '\n');
    }

    // 把 "键：值" 拆开；返回 { key, value } 或 null
    function splitKeyValue(line) {
        var m = line.match(/^\s*([^:\uFF1A]+)\s*[:\uFF1A]\s*(.*)$/);
        if (!m) return null;
        return { key: m[1].trim(), value: m[2] };
    }

    // 解析行内数组：["a", 'b', c] 或 [a, b, c]（兼容中文逗号、去引号）
    function parseInlineArray(v) {
        v = v.trim();
        if (v.charAt(0) === '[') {
            // 去掉外层方括号
            var inner = v.replace(/^\[/, '').replace(/\]$/, '');
            return inner.split(/[,，]/).map(function (s) {
                return unquote(s);
            }).filter(function (s) { return s.length > 0; });
        }
        // 没有方括号也按逗号拆一次，防止新人写成  photos: a.jpg, b.jpg
        return v.split(/[,，]/).map(unquote).filter(function (s) { return s.length > 0; });
    }

    function parse(text) {
        if (hasJsYaml()) {
            // 交由 js-yaml 处理，得到标准结构后再做字段归一
            try {
                var doc = global.jsyaml.load(text);
                return normalizeItems(doc && doc.items ? doc.items : []);
            } catch (e) {
                // js-yaml 解析失败时退回内置解析，尽量仍能把页面撑起来
                if (global.console) {
                    console.warn('js-yaml 解析失败，改用内置解析：', e);
                }
            }
        }

        var items = [];
        var cur = null;       // 当前条目
        var parentKey = null; // 当前处于哪个嵌套块（如 action）
        var parentIndent = -1;

        text.split(/\r?\n/).forEach(function (rawLine) {
            // 去掉注释与空行（注意：值里出现的 # 不处理，本项目用不到）
            var line = rawLine.replace(/\s+$/, '');
            var trimmed = line.trim();
            if (!trimmed || trimmed.charAt(0) === '#') return;

            var indent = line.length - line.replace(/^\s+/, '').length;
            var isItem = /^-\s+/.test(trimmed);   // 以 "- " 开头 = 新条目

            if (isItem) {
                cur = {};
                items.push(cur);
                parentKey = null;
                parentIndent = -1;
                // 去掉开头的 "- "
                trimmed = trimmed.replace(/^-\s+/, '');
                indent += 2;
            }

            if (!cur) return;   // 列表开始前的顶层键（updated 等）忽略

            var kv = splitKeyValue(trimmed);
            if (!kv) return;

            // 判断是否处于上一层的嵌套块中（缩进比 parentIndent 深）
            if (parentKey && indent > parentIndent) {
                cur[parentKey][kv.key] = unquote(kv.value);
                return;
            }
            parentKey = null;

            if (kv.value.trim() === '') {
                // 空值 + 后面缩进 → 视为嵌套对象（如 action:）
                cur[kv.key] = {};
                parentKey = kv.key;
                parentIndent = indent;
                return;
            }
            if (kv.key === 'photos') {
                cur[kv.key] = parseInlineArray(kv.value);
            } else {
                cur[kv.key] = unquote(kv.value);
            }
        });

        return normalizeItems(items);
    }

    // 字段归一：丢掉空字段；中文冒号残留的清掉；action 缺 href 时视为无按钮
    function normalizeItems(list) {
        if (!Array.isArray(list)) return [];
        return list.map(function (it) {
            if (!it || typeof it !== 'object') return null;
            var o = {
                date: (it.date == null ? '' : String(it.date)).trim(),
                title: (it.title == null ? '' : String(it.title)).trim(),
                desc: (it.desc == null ? '' : String(it.desc)).trim()
            };
            if (it.note) o.note = String(it.note);
            if (it.action && it.action.href) {
                o.action = {
                    text: it.action.text ? String(it.action.text) : '点击查看',
                    href: String(it.action.href).trim()
                };
            }
            if (Array.isArray(it.photos) && it.photos.length) {
                o.photos = it.photos.filter(Boolean);
            }
            return o;
        }).filter(function (o) {
            return o && (o.date || o.title || o.desc);
        });
    }

    global.parseNewsYaml = parse;
})(typeof window !== 'undefined' ? window : this);
