// src/registry.ts
var e = {
	owner: "pi-bot-command",
	name: "help",
	aliases: ["帮助"],
	description: "查看指令列表或指定指令的帮助",
	parameters: [{
		name: "指令",
		syntax: "[指令]",
		required: !1,
		rest: !1,
		type: "string"
	}],
	options: [],
	examples: ["help help"]
};
function t(e, t) {
	return [e + t.name, ...t.parameters.map((e) => e.syntax)].join(" ");
}
function n(e, n) {
	let r = ["用法：" + t(e, n)];
	n.description && r.push(n.description), n.aliases.length && r.push("别名：" + n.aliases.join("、")), r.push("选项：");
	for (let e of n.options) {
		let t = e.flags.join(", ") + (e.value ? " " + e.value.syntax : "");
		r.push("  " + t + (e.description ? "  " + e.description : ""));
	}
	return r.push("  -h, --help  查看帮助"), n.examples.length && r.push("示例：", ...n.examples.map((t) => "  " + e + t)), r.join("\n");
}
var r = class extends Error {};
function i(e, t) {
	if (e.type === "segment") {
		if (typeof t != "object") throw new r(e.name + " 需要非文本消息段");
		return t;
	}
	if (typeof t != "string") throw new r(e.name + " 需要文本");
	if (e.type === "string" || e.type === "text") return t;
	let n = Number(t);
	if (!t.trim() || !Number.isFinite(n)) throw new r(e.name + " 需要有效数字");
	if (e.type === "integer" && !Number.isSafeInteger(n)) throw new r(e.name + " 需要安全整数");
	return n;
}
function a(e, t) {
	let n = [], a = 0;
	for (let o of e) {
		if (a >= t.length) {
			if (o.required) throw new r("缺少参数 " + o.name);
			break;
		}
		if (o.type === "text") n.push(t.slice(a).map((e) => i(o, e)).join(" ")), a = t.length;
		else if (o.rest) for (; a < t.length;) n.push(i(o, t[a++]));
		else n.push(i(o, t[a++]));
	}
	if (a < t.length) throw new r("位置参数过多");
	return Object.freeze(n);
}
function o(e, t) {
	let { event: o } = e, s = new Map(t.options.flatMap((e) => e.flags.map((t) => [t, e]))), { args: c, flags: l } = e.read((e) => !!s.get(e)?.value, t.parameters.findIndex((e) => e.type === "text"));
	if (l.some(({ flag: e, value: t }) => (e === "-h" || e === "--help") && t === !0)) return n(o.prefix, t);
	let u = Object.create(null);
	for (let { flag: e, value: t } of l) {
		let n = s.get(e);
		if (!n) throw new r("未知选项 " + e);
		let a = n.value;
		if (!a) {
			if (typeof t != "boolean") throw new r(e + " 是开关，不接受参数");
			u[n.key] = t;
		} else if (typeof t == "string") u[n.key] = i(a, t);
		else if (t && !a.required) u[n.key] = !0;
		else throw new r(e + " 需要参数 " + a.name);
	}
	return Object.freeze({
		...o,
		name: t.name,
		definition: t,
		args: a(t.parameters, c),
		options: Object.freeze(u)
	});
}
function s(i, a) {
	let { event: s } = i, { prefix: c, name: l } = s, u = /* @__PURE__ */ new Map();
	for (let e of a) for (let t of [e.name, ...e.aliases]) u.set(t, u.has(t) ? null : e);
	for (let t of [e.name, ...e.aliases]) u.set(t, e);
	let d = u.get(l);
	if (d === void 0) return s;
	let f = (e) => "指令名冲突：" + e;
	if (!d) return f(l);
	try {
		let t = o(i, d);
		if (typeof t == "string" || d !== e) return t;
		let r = t.args[0];
		if (typeof r == "string") {
			let e = u.get(r);
			return e === null ? f(r) : e ? n(c, e) : "未找到指令：" + r;
		}
		let s = ["可用指令："], l = /* @__PURE__ */ new Set([e.name, ...a.map((e) => e.name)]);
		for (let e of [...l].sort()) {
			let t = u.get(e);
			s.push(t ? c + e + (t.description ? "  " + t.description : "") : f(e));
		}
		return s.push("发送 " + c + "help 指令名 查看详细用法。"), s.join("\n");
	} catch (e) {
		if (!(e instanceof r)) throw e;
		return e.message + "\n用法：" + t(c, d) + "\n查看帮助：" + c + "help " + l;
	}
}
// src/parse.ts
var c = /* @__PURE__ */ new Map([
	["\"", "\""],
	["'", "'"],
	["“", "”"],
	["‘", "’"]
]);
function l(e) {
	if (!e.segments) return [e.text];
	let t = [];
	for (let n of e.segments) {
		let e = t.at(-1);
		n.type === "text" ? typeof e == "string" ? t[t.length - 1] = e + n.text : t.push(n.text) : t.push(n);
	}
	return t;
}
function u(e, t) {
	let n = "", r = !1, i = !1, a;
	function o() {
		r && t.push({
			value: n,
			literal: i
		}), n = "", r = i = !1;
	}
	for (let t = 0; t < e.length; t++) {
		let s = e[t];
		if (s === "\\") {
			let a = e[t + 1];
			r || (i = !0), a && (/[\s\\'"“”‘’]/.test(a) || !r && a === "-") ? (n += a, t++) : n += s;
		} else if (a) s === a ? a = void 0 : n += s;
		else if (/\s/.test(s)) {
			o();
			continue;
		} else c.has(s) && (!r || n.endsWith("=")) ? (r || (i = !0), a = c.get(s)) : n += s;
		r = !0;
	}
	return o(), !a;
}
var d = /^(?:--([\p{L}_][\p{L}\p{N}_.-]*)|-([a-zA-Z]+))(?:=([\s\S]*))?$/u;
function f(e, t, n = -1) {
	let r = [], i = [], a = !1;
	for (let o = 0; o < e.length; o++) {
		let { value: s, literal: c } = e[o];
		if (r.length > n && n >= 0 && (a = !0), a || c || typeof s != "string") {
			r.push(s);
			continue;
		}
		if (s === "--") {
			a = !0;
			continue;
		}
		let l = d.exec(s);
		if (!l) {
			r.push(s);
			continue;
		}
		let [, u, f, p] = l;
		if (u?.startsWith("no-") && u.length > 3 && p === void 0) {
			i.push({
				flag: "--" + u.slice(3),
				value: !1
			});
			continue;
		}
		let m = u ? "--" + u : "-" + f.at(-1);
		if (f) for (let e of f.slice(0, -1)) i.push({
			flag: "-" + e,
			value: !0
		});
		let h = e[o + 1];
		p === void 0 ? t(m) && h && typeof h.value == "string" && (h.literal || h.value !== "--" && !d.test(h.value)) ? (i.push({
			flag: m,
			value: h.value
		}), o++) : i.push({
			flag: m,
			value: !0
		}) : i.push({
			flag: m,
			value: p
		});
	}
	return {
		args: r,
		flags: i
	};
}
function p(e) {
	return e.replace(/^--?/, "");
}
function m(e, t) {
	let n = l(e), r = n[0];
	if (typeof r != "string") return;
	let i = t.find((e) => r.startsWith(e));
	if (!i) return;
	let a = r.slice(i.length).trimStart(), o = /^[^\s"'“”‘’\\]+(?=\s|$)/.exec(a)?.[0];
	if (!o) return;
	let s = a.slice(o.length), c = [];
	n[0] = s;
	for (let e of n) if (typeof e != "string") c.push({
		value: e,
		literal: !0
	});
	else if (!u(e, c)) return;
	let d = (e, t) => f(c, e, t), m = (...e) => {
		let t = new Set(e), { args: n, flags: r } = d((e) => t.has(p(e))), i = Object.create(null);
		for (let { flag: e, value: t } of r) i[p(e)] = t;
		return {
			args: Object.freeze(n),
			options: Object.freeze(i)
		};
	};
	return {
		event: Object.freeze({
			message: e,
			prefix: i,
			name: o,
			invoked: o,
			rawArgs: e.text.slice(r.length - s.length).trim(),
			...m(),
			withValues: m
		}),
		read: d
	};
}
// src/index.ts
var h = { setup(e) {
	let t = String(e.values.prefix).split(/\r?\n/).map((e) => e.trim()).filter(Boolean).sort((e, t) => t.length - e.length);
	e.use("bot.message", async (n, r, i) => {
		let a = m(n, t);
		if (!a) return r();
		let o = [];
		await e.emit("command.collect", { register(e) {
			o.push(e);
		} }, i.signal), i.signal.throwIfAborted();
		let c = s(a, o);
		if (typeof c == "string" ? await n.reply(c) : await e.emit("bot.command", c, i.signal), !e.values.consume) return r();
	}, 100);
} };
export { h as default };
