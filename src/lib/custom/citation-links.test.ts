import { Marked } from 'marked';
import { expect, it } from 'vitest';
import citationExtension from '../utils/marked/citation-extension';

const tokens = (md: string) => {
	const marked = new Marked();
	marked.use(citationExtension());
	const out: string[] = [];
	marked.walkTokens(marked.lexer(md), (token: any) => {
		if (token.type === 'link') out.push(`${token.text}>${token.href}`);
		if (token.type === 'citation') out.push(token.ids.join());
	});
	return out;
};

it('keeps a Markdown link whose label is a number', () => {
	expect(tokens('[3](/case/f/p/8)')).toEqual(['3>/case/f/p/8']);
	expect(tokens('[3, 4](/case/f/p/8 "note")')).toEqual(['3, 4>/case/f/p/8']);
	expect(tokens('[1][3](/case/f/p/8), [2].')).toEqual(['1', '3>/case/f/p/8', '2']);
	expect(tokens('- **[4](/a)**\n- [5](https://example.com/a(b))')).toEqual([
		'4>/a',
		'5>https://example.com/a(b)'
	]);
});

it('still reads citations', () => {
	expect(tokens('Text [1], [2,3][4#bar] and [5] (see above).')).toEqual(['1', '2,3,4', '5']);
	expect(tokens('[1](see above)')).toEqual(['1']);
});
