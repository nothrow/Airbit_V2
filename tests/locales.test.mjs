import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8')
const source = ts.createSourceFile('airbit.ts', read('airbit.ts'), ts.ScriptTarget.ES2022, true)
const blocks = {}, docs = {}, problems = []

const comments = node => (ts.getLeadingCommentRanges(source.text, node.pos) ?? []).map(r => source.text.slice(r.pos, r.end)).join('\n')
const attribute = (text, name) => text.match(new RegExp(`(?:^|\\s)${name}="((?:[^"\\\\]|\\\\.)*)"`))?.[1]
for (const node of source.statements) {
    const text = comments(node)
    if (ts.isEnumDeclaration(node)) {
        for (const m of node.members) {
            blocks[`${node.name.text}.${m.name.text}|block`] = attribute(comments(m), 'block')
            if (node.name.text === 'AirbitProblem') problems.push(m.initializer.text)
        }
    } else if (ts.isModuleDeclaration(node)) {
        blocks['airbit|block'] = blocks['{id:category}Airbit'] = attribute(text, 'block')
        docs.airbit = text
        for (const f of node.body.statements.filter(ts.isFunctionDeclaration)) {
            const name = `airbit.${f.name.text}`, about = comments(f)
            blocks[`${name}|block`] = attribute(about, 'block')
            blocks[`{id:group}${attribute(about, 'group')}`] = 'group'
            docs[name] = about
            for (const p of f.parameters) docs[`${name}|param|${p.name.text}`] = about.match(`@param ${p.name.text} (.+)`)?.[1]
        }
    }
}
const config = JSON.parse(read('pxt.json'))

test('every block and help text exists in English and Czech', () => {
    for (const [suffix, english] of [['strings', blocks], ['jsdoc-strings', docs]]) {
        const file = `_locales/cs/${config.name}-${suffix}.json`
        assert.ok(config.files.includes(file))
        const czech = JSON.parse(read(file))
        for (const [key, value] of Object.entries(english)) assert.ok(value, `English text missing: ${key}`)
        assert.deepEqual(Object.keys(czech).sort(), Object.keys(english).sort())
        assert.ok(Object.values(czech).every(v => v.trim()))
    }
})

test('Czech blocks use the same parameters', () => {
    const czech = JSON.parse(read('_locales/cs/airbit-strings.json'))
    const parameters = s => (s.match(/(?<!\\)%\w+/g) ?? []).sort()
    for (const key of Object.keys(blocks)) assert.deepEqual(parameters(czech[key]), parameters(blocks[key].replaceAll('\\\\', '\\')), key)
})

test('both READMEs explain every problem and show the same programs', () => {
    const [en, cs] = [read('README.md'), read('_locales/cs/README.md')]
    for (const text of [en, cs]) for (const n of problems) assert.match(text, new RegExp(`^\\| ${n} \\|`, 'm'))
    const programs = t => t.match(/```blocks[\s\S]*?```/g)
    assert.deepEqual(programs(cs), programs(en))
})

test('the READMEs show the program that is really compiled', () => {
    const program = read('test.ts').split('\n').slice(2).join('\n').trim()
    for (const f of ['README.md', '_locales/cs/README.md']) assert.ok(read(f).includes(program), f)
})
