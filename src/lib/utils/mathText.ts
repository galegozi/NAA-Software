/**
 * Tiny markup for formulas: `_{…}` is a subscript, `^{…}` a superscript, and
 * both may nest (`e^{−λ · t_{irr}}`). Everything else is literal text. Parsed
 * into a tree so it can be rendered without `{@html}`.
 */
export type MathNode =
	{ kind: 'text'; text: string } | { kind: 'sub' | 'sup'; children: MathNode[] };

export function parseMathText(source: string): MathNode[] {
	let pos = 0;

	function parse(untilBrace: boolean): MathNode[] {
		const nodes: MathNode[] = [];
		let text = '';
		const flush = () => {
			if (text) {
				nodes.push({ kind: 'text', text });
				text = '';
			}
		};
		while (pos < source.length) {
			const ch = source[pos];
			if (untilBrace && ch === '}') {
				pos++;
				flush();
				return nodes;
			}
			if ((ch === '_' || ch === '^') && source[pos + 1] === '{') {
				flush();
				pos += 2;
				nodes.push({ kind: ch === '_' ? 'sub' : 'sup', children: parse(true) });
				continue;
			}
			text += ch;
			pos++;
		}
		flush();
		return nodes;
	}

	return parse(false);
}
