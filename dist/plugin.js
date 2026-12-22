// assets/command.ts
function e(e) {
	let t = e.startsWith("<");
	if (!(t ? e.endsWith(">") : e.startsWith("[") && e.endsWith("]"))) throw Error("无效参数 " + e);
	let n = /^(\.\.\.)?([\p{L}_][\p{L}\p{N}_-]*)(?::(string|integer|number|text|segment)|(\.\.\.))?$/u.exec(e.slice(1, -1));
	if (!n) throw Error("无效参数 " + e);
	let r = n[4] ? "text" : n[3] ?? "string";
	if (n[1] && r === "text") throw Error("变长参数不能同时使用 text");
	return Object.freeze({
		name: n[2],
		type: r,
		required: t,
		rest: !!n[1],
		syntax: e
	});
}
function t(e) {
	if (!/^[^\s"'“”‘’\\<>\[\]]+$/.test(e) || e === "help" || e === "帮助") throw Error("无效或保留的指令名 " + e);
}
var n = /^[\p{L}_][\p{L}\p{N}_.-]*$/u;
function r(t, r, i) {
	if (!n.test(t) || t.startsWith("no-") || t === "help") throw Error("无效选项名 " + t);
	let a = r.trim().replace(/,\s*(?=-)/g, " ").split(/\s+/), o = [];
	for (; a[0]?.startsWith("-");) {
		let e = a.shift();
		if (!/^-[a-zA-Z]$/.test(e) && !(e.startsWith("--") && n.test(e.slice(2)))) throw Error("无效选项 " + e);
		o.push(e);
	}
	o.some((e) => e.startsWith("--")) || o.push("--" + t);
	let s = /^[<\[]/.test(a[0] ?? "") ? e(a.shift()) : void 0;
	if (s && (s.rest || s.type === "text" || s.type === "segment")) throw Error("选项仅支持单个字符串或数值 " + t);
	if (i && a.join(" ")) throw Error("请只填写一次选项说明 " + t);
	return Object.freeze({
		key: t,
		flags: Object.freeze(o),
		value: s,
		description: i ?? a.join(" ")
	});
}
function i(e) {
	return Object.freeze(e.aliases), Object.freeze(e.options), Object.freeze(e.examples), e;
}
async function a(e, t, n) {
	n.throwIfAborted();
	let r = await e({
		...t,
		signal: n
	}, ...t.args);
	n.throwIfAborted(), r?.length && await t.message.reply(r);
}
function o(n, { id: i, signal: a }, o, s = "") {
	let [c = "", ...l] = o.trim().split(/\s+/);
	t(c);
	let u = l.findIndex((e) => !e.startsWith("<") && !e.startsWith("["));
	if (u >= 0) {
		if (s) throw Error("请只填写一次指令说明 " + c);
		s = l.splice(u).join(" ");
	}
	let d = l.map(e), f = /* @__PURE__ */ new Set();
	for (let [e, t] of d.entries()) {
		if (f.has(t.name) || t.required && e > 0 && !d[e - 1].required || (t.rest || t.type === "text") && e !== d.length - 1) throw Error("参数名重复或位置错误 " + t.syntax);
		f.add(t.name);
	}
	let p = [], m = [], h = [], g = /* @__PURE__ */ new Set(["-h", "--help"]), _ = Object.freeze({
		owner: i,
		name: c,
		description: s,
		parameters: Object.freeze(d),
		aliases: p,
		options: m,
		examples: h
	}), v = { signal: a };
	return n.set(_, v), {
		alias(...e) {
			for (let n of e) {
				if (t(n), n === c || p.includes(n)) throw Error("重复别名 " + n);
				p.push(n);
			}
			return this;
		},
		option(e, t, n) {
			let i = r(e, t, n);
			if (m.some((t) => t.key === e)) throw Error("重复选项 " + e);
			for (let e of i.flags) {
				if (g.has(e) || e.startsWith("--no-")) throw Error("重复或保留的选项 " + e);
				g.add(e);
			}
			return m.push(i), this;
		},
		example(e) {
			return h.push(e), this;
		},
		action(e) {
			if (v.handler) throw Error("指令已绑定处理器 " + c);
			v.handler = e;
		}
	};
}
// src/registry.ts
var s = {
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
function c(e, t) {
	return [e + t.name, ...t.parameters.map((e) => e.syntax)].join(" ");
}
function l(e, t) {
	let n = ["用法：" + c(e, t)];
	t.description && n.push(t.description), t.aliases.length && n.push("别名：" + t.aliases.join("、")), n.push("选项：");
	for (let e of t.options) {
		let t = e.flags.join(", ") + (e.value ? " " + e.value.syntax : "");
		n.push("  " + t + (e.description ? "  " + e.description : ""));
	}
	return n.push("  -h, --help  查看帮助"), t.examples.length && n.push("示例：", ...t.examples.map((t) => "  " + e + t)), n.join("\n");
}
var u = class extends Error {};
function d(e, t) {
	if (e.type === "segment") {
		if (typeof t != "object") throw new u(e.name + " 需要非文本消息段");
		return t;
	}
	if (typeof t != "string") throw new u(e.name + " 需要文本");
	if (e.type === "string" || e.type === "text") return t;
	let n = Number(t);
	if (!t.trim() || !Number.isFinite(n)) throw new u(e.name + " 需要有效数字");
	if (e.type === "integer" && !Number.isSafeInteger(n)) throw new u(e.name + " 需要安全整数");
	return n;
}
function f(e, t) {
	let n = [], r = 0;
	for (let i of e) {
		if (r >= t.length) {
			if (i.required) throw new u("缺少参数 " + i.name);
			break;
		}
		if (i.type === "text") n.push(t.slice(r).map((e) => d(i, e)).join(" ")), r = t.length;
		else if (i.rest) for (; r < t.length;) n.push(d(i, t[r++]));
		else n.push(d(i, t[r++]));
	}
	if (r < t.length) throw new u("位置参数过多");
	return Object.freeze(n);
}
function p(e) {
	return {
		definition: e,
		lookup: new Map(e.options.flatMap((e) => e.flags.map((t) => [t, e]))),
		textIndex: e.parameters.findIndex((e) => e.type === "text")
	};
}
function m(e, { definition: t, lookup: n, textIndex: r }) {
	let { event: i } = e, { args: a, flags: o } = e.read((e) => !!n.get(e)?.value, r);
	if (o.some(({ flag: e, value: t }) => (e === "-h" || e === "--help") && t === !0)) return l(i.prefix, t);
	let s = Object.create(null);
	for (let { flag: e, value: t } of o) {
		let r = n.get(e);
		if (!r) throw new u("未知选项 " + e);
		let i = r.value;
		if (!i) {
			if (typeof t != "boolean") throw new u(e + " 是开关，不接受参数");
			s[r.key] = t;
		} else if (typeof t == "string") s[r.key] = d(i, t);
		else if (t && !i.required) s[r.key] = !0;
		else throw new u(e + " 需要参数 " + i.name);
	}
	return Object.freeze({
		...i,
		name: t.name,
		definition: t,
		args: f(t.parameters, a),
		options: Object.freeze(s)
	});
}
function h(e) {
	let t = /* @__PURE__ */ new Map(), n = /* @__PURE__ */ new Set([s.name]);
	for (let r of e) {
		let e = p(r);
		n.add(r.name);
		for (let n of [r.name, ...r.aliases]) t.set(n, t.has(n) ? null : e);
	}
	let r = p(s);
	for (let e of [s.name, ...s.aliases]) t.set(e, r);
	let i = [...n].sort(), a = (e) => "指令名冲突：" + e;
	return (e) => {
		let { event: n } = e, { prefix: r, name: o } = n, d = t.get(o);
		if (d === void 0) return n;
		if (!d) return a(o);
		let { definition: f } = d;
		try {
			let n = m(e, d);
			if (typeof n == "string" || f !== s) return n;
			let o = n.args[0];
			if (typeof o == "string") {
				let e = t.get(o);
				return e === null ? a(o) : e ? l(r, e.definition) : "未找到指令：" + o;
			}
			let c = ["可用指令："];
			for (let e of i) {
				let n = t.get(e)?.definition;
				c.push(n ? r + e + (n.description ? "  " + n.description : "") : a(e));
			}
			return c.push("发送 " + r + "help 指令名 查看详细用法。"), c.join("\n");
		} catch (e) {
			if (!(e instanceof u)) throw e;
			return e.message + "\n用法：" + c(r, f) + "\n查看帮助：" + r + "help " + o;
		}
	};
}
// src/lifecycle.ts
function g(e) {
	let t = e.events?.register("command.collect");
	if (!t?.emitTo || !t.subscribers) throw Error("请更新 Pi Bot 宿主以支持事件定向发送");
	let n = /* @__PURE__ */ new Map(), r = /* @__PURE__ */ new Map(), a = h(r.keys());
	async function s(s, c) {
		if (n.has(s)) return;
		let l = new AbortController(), u = /* @__PURE__ */ new Map(), d = !0, f = !1, p;
		function m() {
			if (n.get(s) === m && (n.delete(s), p?.removeEventListener("abort", m), l.abort(), f && !e.signal.aborted)) {
				for (let e of u.keys()) r.delete(e);
				a = h(r.keys());
			}
		}
		n.set(s, m);
		function g(e, t) {
			if (!d || e !== s || l.signal.aborted) throw Error("指令注册作用域无效");
			if (t) {
				if (t.throwIfAborted(), p && p !== t) throw Error("指令作用域不一致");
				p || (p = t, t.addEventListener("abort", m, { once: !0 }));
			}
		}
		let _ = Object.assign((e, t, n) => (g(e.id, e.signal), o(u, {
			id: s,
			signal: l.signal
		}, t, n)), { register(e, t) {
			g(e.owner, t), u.set(e, { signal: l.signal });
		} }), v = AbortSignal.any([c, l.signal]);
		try {
			if (await t.emitTo(s, _, v), v.throwIfAborted(), !u.size) return;
			for (let [e, t] of u) i(e), Object.freeze(t);
			let e = h([...r.keys(), ...u.keys()]);
			for (let [e, t] of u) r.set(e, t);
			a = e, f = !0;
		} catch {
			!v.aborted && !e.signal.aborted && console.warn("指令注册失败", s);
		} finally {
			d = !1, f || m();
		}
	}
	return e.on("plugin.started", async ({ id: n }, r) => {
		if (r.origin !== "$runtime") return;
		let i = t.subscribers();
		n === e.id ? await Promise.all(i.map((e) => s(e, r.signal))) : i.includes(n) && await s(n, r.signal);
	}), e.on("plugin.stopping", ({ id: e }, t) => {
		t.origin === "$runtime" && n.get(e)?.();
	}), e.dispose(() => {
		for (let e of n.values()) e();
		r.clear(), a = h(r.keys());
	}), {
		resolve: (e) => a(e),
		binding: (e) => r.get(e)
	};
}
// src/parse.ts
var _ = /* @__PURE__ */ new Map([
	["\"", "\""],
	["'", "'"],
	["“", "”"],
	["‘", "’"]
]);
function v(e) {
	if (!e.segments) return [e.text];
	let t = [];
	for (let n of e.segments) {
		let e = t.at(-1);
		n.type === "text" ? typeof e == "string" ? t[t.length - 1] = e + n.text : t.push(n.text) : t.push(n);
	}
	return t;
}
function y(e, t) {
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
		} else _.has(s) && (!r || n.endsWith("=")) ? (r || (i = !0), a = _.get(s)) : n += s;
		r = !0;
	}
	return o(), !a;
}
var b = /^(?:--([\p{L}_][\p{L}\p{N}_.-]*)|-([a-zA-Z]+))(?:=([\s\S]*))?$/u;
function x(e, t, n = -1) {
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
		let l = b.exec(s);
		if (!l) {
			r.push(s);
			continue;
		}
		let [, u, d, f] = l;
		if (u?.startsWith("no-") && u.length > 3 && f === void 0) {
			i.push({
				flag: "--" + u.slice(3),
				value: !1
			});
			continue;
		}
		let p = u ? "--" + u : "-" + d.at(-1);
		if (d) for (let e of d.slice(0, -1)) i.push({
			flag: "-" + e,
			value: !0
		});
		let m = e[o + 1];
		f === void 0 ? t(p) && m && typeof m.value == "string" && (m.literal || m.value !== "--" && !b.test(m.value)) ? (i.push({
			flag: p,
			value: m.value
		}), o++) : i.push({
			flag: p,
			value: !0
		}) : i.push({
			flag: p,
			value: f
		});
	}
	return {
		args: r,
		flags: i
	};
}
function S(e) {
	return e.replace(/^--?/, "");
}
function C(e, t) {
	let n = v(e), r = n[0];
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
	else if (!y(e, c)) return;
	let l = (e, t) => x(c, e, t), u = (...e) => {
		let t = new Set(e), { args: n, flags: r } = l((e) => t.has(S(e))), i = Object.create(null);
		for (let { flag: e, value: t } of r) i[S(e)] = t;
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
			...u(),
			withValues: u
		}),
		read: l
	};
}
// src/index.ts
var w = { setup(e) {
	let t = String(e.values.prefix).split(/\r?\n/).map((e) => e.trim()).filter(Boolean).sort((e, t) => t.length - e.length), n = g(e), r = e.events.register("bot.command");
	r.on(async (t, r) => {
		if (r.origin !== e.id || !t.definition) return;
		let i = n.binding(t.definition)?.handler;
		i && await a(i, t, r.signal);
	}), e.use("bot.message", async (i, a, o) => {
		let s = C(i, t);
		if (!s) return a();
		let c = n.resolve(s);
		if (typeof c == "string") await i.reply(c);
		else {
			let e = c.definition && n.binding(c.definition), t = e ? AbortSignal.any([o.signal, e.signal]) : o.signal;
			await r.emit(c, t);
		}
		if (!e.values.consume) return a();
	}, 100);
} };
export { w as default };
