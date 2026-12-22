// src/parse.ts
var e = /* @__PURE__ */ new Map([
	["\"", "\""],
	["'", "'"],
	["“", "”"],
	["‘", "’"]
]);
function t(e) {
	if (!e.segments) return [e.text];
	let t = [];
	for (let n of e.segments) {
		let e = t.at(-1);
		n.type === "text" ? typeof e == "string" ? t[t.length - 1] = e + n.text : t.push(n.text) : t.push(n);
	}
	return t;
}
function n(t, n) {
	let r = "", i = !1, a = !1, o;
	function s() {
		i && n.push({
			value: r,
			literal: a
		}), r = "", i = a = !1;
	}
	for (let n = 0; n < t.length; n++) {
		let c = t[n];
		if (c === "\\") {
			let e = t[n + 1];
			i || (a = !0), e && (/[\s\\'"“”‘’]/.test(e) || !i && e === "-") ? (r += e, n++) : r += c;
		} else if (o) c === o ? o = void 0 : r += c;
		else if (/\s/.test(c)) {
			s();
			continue;
		} else e.has(c) && (!i || r.endsWith("=")) ? (i || (a = !0), o = e.get(c)) : r += c;
		i = !0;
	}
	return s(), !o;
}
function r(e, t) {
	let n = [], r = Object.create(null), i = !1;
	for (let a = 0; a < e.length; a++) {
		let { value: o, literal: s } = e[a];
		if (i || s || typeof o != "string") {
			n.push(o);
			continue;
		}
		if (o === "--") {
			i = !0;
			continue;
		}
		let c = /^(?:--([\p{L}_][\p{L}\p{N}_.-]*)|-([a-zA-Z]+))(?:=([\s\S]*))?$/u.exec(o);
		if (!c) {
			n.push(o);
			continue;
		}
		let [, l, u, d] = c;
		if (l?.startsWith("no-") && l.length > 3 && d === void 0) {
			r[l.slice(3)] = !1;
			continue;
		}
		let f = l ?? u.at(-1);
		if (u) for (let e of u.slice(0, -1)) r[e] = !0;
		let p = e[a + 1];
		d === void 0 ? t.has(f) && p && typeof p.value == "string" && (p.literal || !/^--|^-[a-zA-Z]/.test(p.value)) ? (r[f] = p.value, a++) : r[f] = !0 : r[f] = d;
	}
	return {
		args: Object.freeze(n),
		options: Object.freeze(r)
	};
}
function i(e, i) {
	let a = t(e), o = a[0];
	if (typeof o != "string") return;
	let s = i.find((e) => o.startsWith(e));
	if (!s) return;
	let c = o.slice(s.length).trimStart(), l = /^[^\s"'“”‘’\\]+(?=\s|$)/.exec(c)?.[0];
	if (!l) return;
	let u = c.slice(l.length), d = [];
	a[0] = u;
	for (let e of a) if (typeof e != "string") d.push({
		value: e,
		literal: !0
	});
	else if (!n(e, d)) return;
	let f = (...e) => r(d, new Set(e));
	return Object.freeze({
		message: e,
		prefix: s,
		name: l,
		rawArgs: e.text.slice(o.length - u.length).trim(),
		...f(),
		withValues: f
	});
}
// src/index.ts
var a = { setup(e) {
	let t = String(e.values.prefix).split(/\r?\n/).map((e) => e.trim()).filter(Boolean).sort((e, t) => t.length - e.length);
	e.use("bot.message", async (n, r, a) => {
		let o = i(n, t);
		if (!o || (await e.emit("bot.command", o, a.signal), !e.values.consume)) return r();
	}, 100);
} };
export { a as default };
