export const PRACTICE_MODES = Object.freeze({
  meaning: { title: '词义识记', caption: '看日语，选中文', dimension: 'meaning', symbol: '文' },
  reading: { title: '汉字读音', caption: '看汉字，选假名', dimension: 'reading', symbol: 'あ' },
  spelling: { title: '读音选词', caption: '看假名与词义，选汉字', dimension: 'reading', symbol: '字' },
  listening: { title: '听音辨词', caption: '听发音，选单词', dimension: 'listening', symbol: '音' },
});

function shuffled(items, random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export const answerLabel = (word, mode) => mode === 'meaning' ? word.meanings[0] : mode === 'reading' ? word.kana : word.written;
const normalized = value => value.normalize('NFKC').replace(/[\s，,；;。.!！?？、()（）]/g, '').toLowerCase();

export function buildPractice(words, mode, { targetIds = null, size = 10, random = Math.random } = {}) {
  if (!PRACTICE_MODES[mode]) throw new Error('请选择练习类型');
  const targets = targetIds ? words.filter(word => targetIds.has(word.id)) : words;
  const questions = [];
  for (const word of shuffled(targets, random)) {
    if (mode === 'reading' && word.written === word.kana) continue;
    const seen = new Set([normalized(answerLabel(word, mode))]);
    const choices = [word];
    const meanings = word.meanings.map(normalized);
    for (const other of shuffled(words, random)) {
      const label = normalized(answerLabel(other, mode));
      if (other.id === word.id || other.kana === word.kana || other.written === word.written || seen.has(label)) continue;
      if (mode === 'meaning' && other.meanings.some(gloss => meanings.some(target => {
        const text = normalized(gloss);
        return target === text || target.includes(text) || text.includes(target);
      }))) continue;
      seen.add(label);
      choices.push(other);
      if (choices.length === 4) break;
    }
    if (choices.length !== 4) continue;
    questions.push({ wordId: word.id, choices: shuffled(choices, random).map(choice => ({ id: choice.id, label: answerLabel(choice, mode) })), correctId: word.id });
    if (questions.length >= size) break;
  }
  return questions;
}
