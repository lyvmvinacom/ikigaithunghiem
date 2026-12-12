import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

export const supabase = createClient('https://dryrwsexgntwgneduvzz.supabase.co', 'sb_publishable_p8XCgAcOH7AT9fDCc6AxVg_tIOP2e0k', {
  auth: { storageKey: 'ikigai-jft-standalone-auth' },
});

const examColumns = 'id,title,description,minutes,revision,metadata_revision,controlled,is_open';
const resultColumns = 'exam_id,score,correct_count,submitted_at';

const brandText = value => typeof value === 'string' ? value.replace(/(?:ikigai|ichigo)\s+education/gi, 'ICHIGO JFT').replace(/ikigai/gi, 'ICHIGO') : value;

function catalogItem(row) {
  return {
    id: row.id,
    title: brandText(row.title),
    source: brandText(row.description),
    minutes: row.minutes,
    questionCount: 50,
    metadataRevision: row.metadata_revision,
    access: { controlled: row.controlled, open: row.is_open, revision: row.metadata_revision },
  };
}

async function query(request, signal) {
  const { data, error } = await request.abortSignal(signal);
  if (error) throw new Error(error.message);
  return data;
}

const role = user => user?.app_metadata?.jft_role;
export const hasJftAccess = user => ['student', 'teacher'].includes(role(user));

export function connectJft(user) {
  const testExamId = user.app_metadata?.jft_test_exam_id;
  const canOpenExam = id => testExamId == null || id === testExamId;
  async function getExam(id, signal) {
    return query(supabase.from('jft_exams').select(examColumns).eq('id', id).single(), signal);
  }

  async function load(id, signal, revision) {
    if (!canOpenExam(id)) throw new Error('Đề này chưa được cấp cho tài khoản thử.');
    const exam = await getExam(id, signal);
    const activeRevision = revision ?? exam.revision;
    const version = await query(supabase.from('jft_exam_versions').select('questions')
      .eq('exam_id', id).eq('revision', activeRevision).single(), signal);
    return {
      format: 'ikigai-jft-1',
      source: 'ICHIGO JFT',
      tests: [{ id, title: brandText(exam.title).slice(0, 120), minutes: exam.minutes,
        questions: version.questions, questionRevision: activeRevision }],
    };
  }

  async function publish(test, description, signal, expected = null) {
    return query(supabase.rpc('jft_publish_exam', {
      p_id: test.id, p_title: brandText(test.title), p_description: brandText(description), p_minutes: test.minutes,
      p_controlled: test.teacherControlled === true,
      p_questions: test.questions, p_expected: expected,
    }).single(), signal);
  }

  async function updateMetadata(id, expected, fields, signal) {
    const result = await query(supabase.from('jft_exams').update({
      ...fields, metadata_revision: expected + 1,
    }).eq('id', id).eq('metadata_revision', expected).select(examColumns).maybeSingle(), signal);
    if (!result) throw new Error('Thiết lập đề đã thay đổi. Hãy tải lại và thử lại.');
    return catalogItem(result);
  }

  const account = {
    id: user.id,
    canManage: role(user) === 'teacher',
    async listExams(signal) {
      const rows = await query(supabase.from('jft_exams').select(examColumns).order('id'), signal);
      return rows.map(row => {
        const exam = catalogItem(row);
        if (testExamId == null) return role(user) === 'student' && user.app_metadata?.jft_all_exams === true
          ? { ...exam, access: { ...exam.access, open: true } } : exam;
        const open = canOpenExam(exam.id);
        return { ...exam, restrictedForAccount: !open, access: { ...exam.access, controlled: true, open } };
      });
    },
    async importExams(serialized, signal, progress) {
      const { tests, source } = JSON.parse(serialized);
      const added = [];
      for (const test of tests) {
        added.push(catalogItem(await publish(test, source, signal)));
        progress({ completed: added.length, total: tests.length, title: test.title });
      }
      return added;
    },
    updateExamDetails(id, title, description, expected, signal) {
      return updateMetadata(id, expected, { title, description }, signal);
    },
    async setExamAccess(id, open, expected, signal) {
      const updated = await updateMetadata(id, expected, { is_open: open }, signal);
      return updated.access;
    },
    async updateExamQuestions(id, revision, changes, signal) {
      const { tests: [test] } = await load(id, signal, revision);
      for (const { number, fields } of changes) {
        const question = test.questions[number - 1];
        const { mp3, listenText, furigana, ...textFields } = fields;
        Object.assign(question, textFields, { editRevision: (question.editRevision ?? 0) + 1 });
        if (listenText) Object.assign(question.listen, listenText);
        if (mp3 !== undefined) Object.assign(question.listen, { mp3, audioUpdated: true });
        if (furigana) question.furigana = { fields: furigana, revision: (question.furigana?.revision ?? 0) + 1 };
      }
      await publish(test, 'ICHIGO JFT', signal, revision);
      return { count: changes.length };
    },
    async saveQuestionEdit(id, number, fields, expected, signal) {
      const { tests: [test] } = await load(id, signal);
      if ((test.questions[number - 1].editRevision ?? 0) !== expected) {
        throw new Error('Câu hỏi đã thay đổi. Hãy mở lại đề trước khi sửa.');
      }
      await account.updateExamQuestions(id, test.questionRevision, [{ number, fields }], signal);
      return { revision: expected + 1 };
    },
    async importAudio(data, signal, progress) {
      const updated = [];
      for (const exam of data.tests) {
        const { tests: [test] } = await load(exam.id, signal);
        const changes = exam.questions.filter(item => test.questions[item.number - 1].listen?.mp3 !== item.mp3)
          .map(({ number, mp3 }) => ({ number, fields: { mp3 } }));
        if (changes.length) await account.updateExamQuestions(exam.id, test.questionRevision, changes, signal);
        updated.push(...exam.questions);
        progress({ completed: updated.length, total: data.tests.length * 12, title: exam.title });
      }
      return updated;
    },
    recent(id, signal) {
      return query(supabase.from('jft_attempts').select(resultColumns).eq('user_id', id)
        .order('submitted_at', { ascending: false }).limit(100), signal);
    },
    async submit(id, examId, attemptId, answers, signal, revision) {
      await query(supabase.from('jft_attempts').upsert({
        attempt_id: attemptId, exam_id: examId, revision, answers,
      }, { onConflict: 'user_id,attempt_id', ignoreDuplicates: true }), signal);
      return query(supabase.from('jft_attempts').select(resultColumns)
        .eq('user_id', id).eq('attempt_id', attemptId).eq('exam_id', examId).single(), signal);
    },
  };

  return { classLink: { verify: async () => 'ready', load }, jftAccount: account };
}
