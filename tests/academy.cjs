const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function load(file, name) {
  const source = fs.readFileSync(path.join(__dirname, '../corsi', file), 'utf8');
  return vm.runInNewContext(source + '\n' + name);
}

const courses = load('catalogo.js', 'courses');
const questions = load('domande.js', 'domande');

test('Ogni modulo Academy ha un test dedicato', () => {
  const ids = Array.from(courses, ([id]) => id);
  assert.deepEqual(ids.sort(), Object.keys(questions).sort());
});

for (const [id, title] of courses) {
  test(title, () => {
    const quiz = questions[id];
    assert.ok(quiz.length >= 3);
    assert.equal(new Set(quiz.map(([q]) => q)).size, quiz.length);
    for (const [prompt, ...choices] of quiz) {
      assert.ok(prompt.trim());
      assert.equal(choices.length, 3);
      assert.ok(choices.every(choice => choice.trim()));
      assert.equal(new Set(choices).size, choices.length);
    }
  });
}
