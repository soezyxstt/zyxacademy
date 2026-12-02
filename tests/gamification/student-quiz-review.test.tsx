import { expect, mock, test } from 'bun:test';
import { NextIntlClientProvider } from 'next-intl';
import React, { type ComponentProps, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { checkAnswerCorrectness } from '@/lib/gamification/question-grading';
import type { Locale } from '@/lib/i18n/locale';
import { projectQuizReviewSnapshot } from '@/lib/quiz/review-release';
import enLearning from '@/messages/en/learning.json';
import enStudentExtras from '@/messages/en/studentExtras.json';
import idLearning from '@/messages/id/learning.json';
import idStudentExtras from '@/messages/id/studentExtras.json';

mock.module('next/link', () => ({ default: ({ children }: any) => <>{children}</> }));
mock.module('@/components/course/course-page-shell', () => ({
  CoursePageShell: ({ title, backLabel, children }: { title: ReactNode; backLabel: ReactNode; children: ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {backLabel}
      {children}
    </main>
  ),
}));
mock.module('@/components/ui/reveal', () => ({ Reveal: ({ children }: any) => <>{children}</> }));
mock.module('@/components/course/markdown-renderer', () => ({ MarkdownRenderer: ({ content }: any) => <>{content}</> }));
mock.module('@/components/course/interactive-document-context', () => ({ InteractiveDocumentAttempt: ({ children }: any) => <>{children}</> }));
mock.module('@/components/course/math-text', () => ({ MathText: ({ children }: any) => <>{children}</> }));
mock.module('@/components/ui/formatted-date', () => ({ FormattedDate: () => <>date</> }));
mock.module('@/components/course/tutor-drawer', () => ({ useTutor: () => ({ openMistake: () => {} }) }));
mock.module('@/components/course/question-source-citation', () => ({ QuestionSourceCitation: () => null }));
const { StudentQuizReview } = await import('@/components/course/student-quiz-review');

const messages = {
  id: { learning: idLearning, studentExtras: idStudentExtras },
  en: { learning: enLearning, studentExtras: enStudentExtras },
};
const attempt = { id: 'attempt', score: null, durationSeconds: null, submittedAt: null };

function renderReview(locale: Locale, props: Partial<ComponentProps<typeof StudentQuizReview>>) {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={messages[locale]}
      timeZone="UTC"
      onError={(error) => { throw error; }}
    >
      <StudentQuizReview
        id="c"
        quizId="quiz"
        template={{ title: 'Quiz' }}
        targetAttempt={attempt}
        snapshot={[]}
        answers={{}}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

test.each(['id', 'en'] as const)('%s released review status and feedback agree with submission grading', (locale) => {
  const cases = [
    { id: 'extra', question_type: 'multiple_choice', correct_indices: [1], acceptable_answers: ['0'], answer: [1, 0], expected: false },
    { id: 'duplicate', question_type: 'multiple_choices', correct_indices: [0, 2], acceptable_answers: ['0'], answer: [0, 0], expected: false },
    { id: 'correct', question_type: 'multiple_choice', correct_indices: [1], acceptable_answers: ['0'], gradedCorrect: false, answer: [1], expected: true },
    { id: 'wrong', question_type: 'multiple_choice', correct_indices: [1], answer: [0], expected: false },
    { id: 'legacy', correct_indices: [0, 2], answer: [2, 0], expected: true },
    { id: 'legacy-text', correct_indices: [], acceptable_answers: ['5'], answer: '5.', expected: true },
    { id: 'stable', question_type: 'multiple_choice', correct_indices: [1], stable_option_ids: ['a', 'b', 'c'], answer: ['b'], expected: true },
  ];
  const labels = locale === 'id'
    ? { correct: 'Benar', incorrect: 'Salah', feedback: 'Tanya Zyra soal ini' }
    : { correct: 'Correct', incorrect: 'Incorrect', feedback: 'Ask Zyra about this question' };
  for (const row of cases) {
    expect(checkAnswerCorrectness(row, row.answer)).toBe(row.expected);
    const question = {
      ...row,
      prompt: row.id,
      options: ['Satu', 'Dua', 'Tiga'],
      explanation: '',
      difficulty: 'easy',
      english: { options: ['One', 'Two', 'Three'] },
    };
    expect(projectQuizReviewSnapshot([question], false, locale)).toEqual([]);
    const html = renderReview(locale, {
      targetAttempt: { ...attempt, score: row.expected ? 100 : 0 },
      snapshot: projectQuizReviewSnapshot([question], true, locale),
      answers: { [row.id]: row.answer },
    });
    expect(html).toContain(`> ${row.expected ? labels.correct : labels.incorrect}<`);
    expect(html.includes(labels.feedback)).toBe(!row.expected);
    expect(html).toContain(row.expected ? '>100%<' : '>0%<');
    if (row.id === 'stable') {
      const selectedOption = locale === 'id' ? 'Dua' : 'Two';
      const selectedRow = html.match(/<li .*?<\/li>/g)?.find((item) => item.includes(`>${selectedOption}<`));
      expect(selectedRow).toContain('border-status-success bg-status-success/10 text-status-success');
    }
  }
});

test.each(['id', 'en'] as const)('%s essay review keeps manual grading and pending states with retained keys', (locale) => {
  const question = { id: 'essay', prompt: 'Essay', options: [], correct_indices: [0], acceptable_answers: ['yes'], question_type: 'essay', explanation: '', difficulty: 'easy', gradedCorrect: false };
  const render = (gradingStatus: string) => renderReview(locale, {
    targetAttempt: { ...attempt, gradingStatus },
    snapshot: [question],
    answers: { essay: 'yes' },
  });
  expect(render('pending')).toContain(locale === 'id' ? '> Menunggu koreksi<' : '> Awaiting grading<');
  expect(render('graded')).toContain(locale === 'id' ? '> Telah dinilai<' : '> Graded<');
});

test.each(['id', 'en'] as const)('%s results show localized duration while discussion is withheld', (locale) => {
  const question = {
    id: 'withheld',
    prompt: 'Withheld prompt',
    options: ['Withheld answer'],
    correct_indices: [0],
    explanation: 'Withheld explanation',
  };
  const props = {
    discussionAvailable: false,
    snapshot: projectQuizReviewSnapshot([question], false, locale),
  };
  const html = renderReview(locale, { ...props, targetAttempt: { ...attempt, score: 100, durationSeconds: 61 } });
  expect(html).toContain(locale === 'id' ? '>Analisis jawaban dan pembahasan<' : '>Answer analysis and discussion<');
  expect(html).toContain(locale === 'id' ? '>Kembali ke kuis<' : '>Back to quiz<');
  expect(html).toContain(locale === 'id' ? '>Skor akhir<' : '>Final score<');
  expect(html).toContain(locale === 'id' ? '>Durasi<' : '>Duration<');
  expect(html).toContain(locale === 'id' ? '>1 menit 1 detik<' : '>1 minute 1 second<');
  expect(html).toContain(locale === 'id' ? 'Pembahasan tidak tersedia saat ini.' : 'The solution is unavailable right now.');
  expect(html).not.toContain('Withheld');
  const short = renderReview(locale, { ...props, targetAttempt: { ...attempt, durationSeconds: 2 } });
  expect(short).toContain(locale === 'id' ? '>2 detik<' : '>2 seconds<');
});
