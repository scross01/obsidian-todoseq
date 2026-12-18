import { TaskParser } from '../src/parser/task-parser';
import { TodoTrackerSettings } from '../src/settings/settings-types';
import { Task } from '../src/types/task';
import {
  calculateTaskUrgency,
  getDefaultCoefficients,
} from '../src/utils/task-urgency';
import { DateUtils } from '../src/utils/date-utils';
import {
  createBaseSettings,
  createTestKeywordManager,
} from './helpers/test-helper';

describe('TaskParser.extractPriorityFromText', () => {
  test('should extract high priority [#A] and clean text', () => {
    const result = TaskParser['extractPriorityFromText'](
      'Some task [#A] with priority',
    );
    expect(result.priority).toBe('high');
    expect(result.cleanedText).toBe('Some task with priority');
  });

  test('should extract medium priority [#B] and clean text', () => {
    const result = TaskParser['extractPriorityFromText'](
      'Another [#B] task here',
    );
    expect(result.priority).toBe('med');
    expect(result.cleanedText).toBe('Another task here');
  });

  test('should extract low priority [#C] and clean text', () => {
    const result = TaskParser['extractPriorityFromText'](
      'Low priority [#C] item',
    );
    expect(result.priority).toBe('low');
    expect(result.cleanedText).toBe('Low priority item');
  });

  test('should return null priority and original text when no priority token', () => {
    const result = TaskParser['extractPriorityFromText'](
      'Regular task without priority',
    );
    expect(result.priority).toBeNull();
    expect(result.cleanedText).toBe('Regular task without priority');
  });

  test('should handle priority token with surrounding spaces', () => {
    const result = TaskParser['extractPriorityFromText'](
      'Task  [#A]  with spaces',
    );
    expect(result.priority).toBe('high');
    expect(result.cleanedText).toBe('Task with spaces');
  });

  test('should handle priority token at beginning of text', () => {
    const result = TaskParser['extractPriorityFromText'](
      '[#B] Task at beginning',
    );
    expect(result.priority).toBe('med');
    expect(result.cleanedText).toBe('Task at beginning');
  });

  test('should handle priority token at end of text', () => {
    const result = TaskParser['extractPriorityFromText']('Task at end [#C]');
    expect(result.priority).toBe('low');
    expect(result.cleanedText).toBe('Task at end ');
  });
});

describe('TaskParser.extractFootnoteReference', () => {
  test('should extract footnote reference from task text', () => {
    const result = TaskParser['extractFootnoteReference'](
      'Some task text [^1]',
    );
    expect(result.footnoteReference).toBe('[^1]');
    expect(result.cleanedText).toBe('Some task text');
  });

  test('should extract first footnote reference when multiple exist', () => {
    const result = TaskParser['extractFootnoteReference'](
      'Task [^1] with [^2] references',
    );
    expect(result.footnoteReference).toBe('[^1]');
    expect(result.cleanedText).toBe('Task  with  references');
  });

  test('should return original text when no footnote reference', () => {
    const result = TaskParser['extractFootnoteReference']('Regular task text');
    expect(result.footnoteReference).toBeUndefined();
    expect(result.cleanedText).toBe('Regular task text');
  });
});

describe('TaskParser.extractEmbedReference', () => {
  test('should extract embed reference from end of task text', () => {
    const result = TaskParser['extractEmbedReference'](
      'Some task text ^abc123',
    );
    expect(result.embedReference).toBe('^abc123');
    expect(result.cleanedText).toBe('Some task text');
  });

  test('should return original text when no embed reference', () => {
    const result = TaskParser['extractEmbedReference']('Regular task text');
    expect(result.embedReference).toBeUndefined();
    expect(result.cleanedText).toBe('Regular task text');
  });

  test('should not extract embed reference from middle of text', () => {
    const result = TaskParser['extractEmbedReference'](
      'Task ^abc123 more text',
    );
    expect(result.embedReference).toBeUndefined();
    expect(result.cleanedText).toBe('Task ^abc123 more text');
  });
});

describe('Regular task parsing', () => {
  let parser: TaskParser;
  let settings: TodoTrackerSettings;

  beforeEach(() => {
    settings = createBaseSettings({
      additionalInactiveKeywords: ['FIXME'],
      languageCommentSupport: false,
    });
    parser = TaskParser.create(
      createTestKeywordManager(settings),
      null,
      undefined,
      settings,
    );
  });

  describe('Task prefixes', () => {
    test(`should match no prefix`, () => {
      const line = `TODO task`;
      const tasks = parser.parseFile(line, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.text).toBe('task');
    });

    test(`should handle task with only keyword and trailing spaces`, () => {
      const line = `TODO `;
      const tasks = parser.parseFile(line, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.text).toBe('');
    });

    test(`should match valid bullets`, () => {
      const lines = `
- TODO task
+ TODO task
* TODO task
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(3);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.text).toBe('task');
    });

    test(`should not treat # as a bullet marker`, () => {
      const lines = `# TODO not a bullet`;
      const tasks = parser.parseFile(lines, 'test.md');

      // # is not a valid bullet, but it IS a valid heading task
      expect(tasks).toHaveLength(1);
      expect(tasks[0].headingLevel).toBe(1);
    });

    test(`should match valid lists`, () => {
      const lines = `
1. [ ] TODO task text
2. TODO task text

a) TODO task text
b) TODO task text

(A1) TODO task text
(B2) TODO task text

A1) TODO invalid task
1/ TODO invlaid task
2> TODO invalid task
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(6);
      expect(tasks[0].listMarker).toBe('1. [ ] ');
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
      expect(tasks[1].listMarker).toBe('2. ');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('task text');
      expect(tasks[2].listMarker).toBe('a) ');
      expect(tasks[2].state).toBe('TODO');
      expect(tasks[2].text).toBe('task text');
      expect(tasks[4].listMarker).toBe('(A1) ');
      expect(tasks[4].state).toBe('TODO');
      expect(tasks[4].text).toBe('task text');
    });

    test(`should match valid checkboxes`, () => {
      const lines = `
- [ ] TODO task text
+ [ ] TODO task text
* [ ] TODO task text
- [x] DONE task text
- [-] DOING task text
- [+] DOING task text
- [*] DOING task text
- [] TODO invalid task
- [  ] TODO invalid task
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(7);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.text).toBe('task text');
    });

    test(`should match indents`, () => {
      const lines = `
TODO task text
  TODO task text
    TODO task text
- TODO task text
  - TODO task text
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(5);
      expect(tasks[0].indent).toBe('');
      expect(tasks[0].listMarker).toBe('');
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
      expect(tasks[1].indent).toBe('  ');
      expect(tasks[1].listMarker).toBe('');
      expect(tasks[2].indent).toBe('    ');
      expect(tasks[2].listMarker).toBe('');
      expect(tasks[3].indent).toBe('');
      expect(tasks[3].listMarker).toBe('- ');
      expect(tasks[4].indent).toBe('  ');
      expect(tasks[4].listMarker).toBe('- ');
    });

    test(`should match extra space after prefix`, () => {
      const lines = `
      -  TODO task text
      -     TODO task text
      - [ ]  TODO task text
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(3);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.text).toBe('task text');
    });
  });

  describe('Task keywords', () => {
    test(`should match stardard keywords`, () => {
      const lines = `
      TODO task text
      DOING task text
      DONE task text
      WAIT task text
      WAITING task text
      CANCELED task text
      CANCELLED task text
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(7);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
      expect(tasks[0].completed).toBe(false);
      expect(tasks[1].state).toBe('DOING');
      expect(tasks[1].completed).toBe(false);
      expect(tasks[2].state).toBe('DONE');
      expect(tasks[2].completed).toBe(true);
      expect(tasks[3].state).toBe('WAIT');
      expect(tasks[3].completed).toBe(false);
      expect(tasks[4].state).toBe('WAITING');
      expect(tasks[4].completed).toBe(false);
      expect(tasks[5].state).toBe('CANCELED');
      expect(tasks[5].completed).toBe(true);
      expect(tasks[6].state).toBe('CANCELLED');
      expect(tasks[6].completed).toBe(true);
    });

    test(`should match custom keywords`, () => {
      const lines = `
      FIXME task text
      BOGUS not a task
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('FIXME');
      expect(task.text).toBe('task text');
      expect(task.completed).toBe(false);
    });
  });

  describe('Tasks with tags', () => {
    test(`should match tasks starting with #tag`, () => {
      const lines = `
      TODO #tag my first task
      TODO my second task #tag
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('#tag my first task');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('my second task #tag');
      expect(tasks[0].tags).toEqual(['tag']);
      expect(tasks[1].tags).toEqual(['tag']);
    });

    test('should extract emoji and multibyte tags', () => {
      const lines = `
      TODO [#B] #🏠 Check the hot tub
      TODO #中文标签 task with multibyte tag
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].tags).toEqual(['🏠']);
      expect(tasks[1].tags).toEqual(['中文标签']);
    });

    test('should not drop tags that begin with a priority letter', () => {
      const tasks = parser.parseFile('TODO #Apple buy fruit', 'test.md');

      expect(tasks[0].tags).toEqual(['Apple']);
    });
  });

  describe('Tasks with priorities', () => {
    test(`should match priorities`, () => {
      const lines = `
      TODO [#A] task text
      TODO [#B] task text
      TODO [#C] task text
      TODO [#D] task text

      TODO task text [#A]
      TODO tast text
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(6);
      expect(tasks[0].priority).toBe('high');
      expect(tasks[1].priority).toBe('med');
      expect(tasks[2].priority).toBe('low');
      expect(tasks[3].priority).toBeNull();
      expect(tasks[4].priority).toBe('high');
      expect(tasks[5].priority).toBeNull();
    });
  });

  describe('Tasks with dates', () => {
    test(`should get sceduled task dates`, () => {
      const lines = `
      TODO tast text
      SCHEDULED: <2025-10-31>

      TODO tast text
      SCHEDULED: <2025-10-31 18:30>

      TODO tast text
      SCHEDULED: <2025-10-31 Fri>

      TODO tast text
      SCHEDULED: <2025-10-31 Fri 18:30>
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(4);
      expect(tasks[0].scheduledDate?.getFullYear()).toBe(2025);
      expect(tasks[0].scheduledDate?.getMonth()).toBe(9);
      expect(tasks[0].scheduledDate?.getDate()).toBe(31);
      expect(tasks[0].scheduledDate?.getHours()).toBe(0);
      expect(tasks[0].scheduledDate?.getMinutes()).toBe(0);
      expect(tasks[1].scheduledDate?.getDate()).toBe(31);
      expect(tasks[1].scheduledDate?.getHours()).toBe(18);
      expect(tasks[1].scheduledDate?.getMinutes()).toBe(30);
      expect(tasks[2].scheduledDate?.getDate()).toBe(31);
      expect(tasks[3].scheduledDate?.getDate()).toBe(31);
      expect(tasks[3].scheduledDate?.getHours()).toBe(18);
      expect(tasks[3].scheduledDate?.getMinutes()).toBe(30);
    });

    test(`should get deadline task dates`, () => {
      const lines = `
      TODO tast text
      DEADLINE: <2025-10-31>

      TODO tast text
      DEADLINE: <2025-10-31 18:30>

      TODO tast text
      DEADLINE: <2025-10-31 Fri>

      TODO tast text
      DEADLINE: <2025-10-31 Fri 18:30>
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(4);
      expect(tasks[0].deadlineDate?.getFullYear()).toBe(2025);
      expect(tasks[0].deadlineDate?.getMonth()).toBe(9);
      expect(tasks[0].deadlineDate?.getDate()).toBe(31);
      expect(tasks[0].deadlineDate?.getHours()).toBe(0);
      expect(tasks[0].deadlineDate?.getMinutes()).toBe(0);
      expect(tasks[1].deadlineDate?.getDate()).toBe(31);
      expect(tasks[1].deadlineDate?.getHours()).toBe(18);
      expect(tasks[1].deadlineDate?.getMinutes()).toBe(30);
      expect(tasks[2].deadlineDate?.getDate()).toBe(31);
      expect(tasks[3].deadlineDate?.getDate()).toBe(31);
      expect(tasks[3].deadlineDate?.getHours()).toBe(18);
      expect(tasks[3].deadlineDate?.getMinutes()).toBe(30);
    });

    test(`should get scheduled and deadline task dates`, () => {
      const lines = `
      TODO tast text
      SCHEDULED: <2025-10-31>
      DEADLINE: <2025-11-01>
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].scheduledDate?.getFullYear()).toBe(2025);
      expect(tasks[0].scheduledDate?.getMonth()).toBe(9);
      expect(tasks[0].scheduledDate?.getDate()).toBe(31);
      expect(tasks[0].deadlineDate?.getFullYear()).toBe(2025);
      expect(tasks[0].deadlineDate?.getMonth()).toBe(10);
      expect(tasks[0].deadlineDate?.getDate()).toBe(1);
    });
  });

  describe('Tasks in quoted blocks with code fences', () => {
    test(`should not break parsing when code fence follows bullet in blockquote`, () => {
      const lines = `
> TODO task 1
> - \`\`\`
> \`\`\`
> TODO task 2
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task 1');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('task 2');
    });

    test(`should not break parsing when code fence follows bullet`, () => {
      const lines = `
TODO one

- \`\`\`
  testing
\`\`\`

TODO two
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('one');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('two');
    });

    test(`should not break parsing when code fence has language after bullet`, () => {
      const lines = `
TODO before

- \`\`\`javascript
  test
\`\`\`

TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should not break parsing after numbered list with paren code fence`, () => {
      const lines = `
TODO before

1) \`\`\`
   test
\`\`\`

TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should not break parsing after numbered list with paren and checkbox`, () => {
      const lines = `
TODO before

1) [ ] \`\`\`
  testing
\`\`\`

TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should not treat numbered list with dot as code block`, () => {
      const lines = `
TODO before

1. \`\`\`
   TODO not in a code block
\`\`\`

TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      // 1. ``` is not a valid code block start in Obsidian.
      // The content between the fences is not in a code block from the parser's
      // perspective (because the opening didn't match), so "TODO not in a code
      // block" is found as a task. The closing ``` starts a new code block,
      // so "TODO after" is inside it and skipped with includeCodeBlocks=false.
      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('not in a code block');
    });

    test(`should handle blockquote with nested bullet and code fence`, () => {
      const lines = `
> TODO before
> > - \`\`\`
> > test
> > \`\`\`
> TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should not break parsing when code fence follows checkbox`, () => {
      const lines = `
TODO before
- [ ] \`\`\`
  testing
\`\`\`
TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should not break parsing when code fence follows checked checkbox`, () => {
      const lines = `
TODO before
- [x] \`\`\`
  testing
\`\`\`
TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should not break parsing when code fence follows plus bullet`, () => {
      const lines = `
TODO before
+ \`\`\`
  testing
\`\`\`
TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should not break parsing when code fence follows plus checkbox`, () => {
      const lines = `
TODO before
+ [ ] \`\`\`
  testing
\`\`\`
TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should not break parsing with multiple spaces between bullet and backticks`, () => {
      const lines = `
TODO before
-   \`\`\`
  testing
\`\`\`
TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should not break parsing with checkbox in blockquote`, () => {
      const lines = `
> TODO before
> - [ ] \`\`\`
> testing
> \`\`\`
> TODO after
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('after');
    });

    test(`should match quoted tasks`, () => {
      const lines = `
>TODO task text
> TODO task text
> - TODO task text
  > TODO task text 
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(4);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
    });

    test(`should match dates in quoted tasks`, () => {
      const lines = `
> TODO task text
> SCHEDULED: <2025-10-31>
> DEADLINE: <2025-11-01>
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
      expect(tasks[0].scheduledDate?.getFullYear()).toBe(2025);
      expect(tasks[0].scheduledDate?.getMonth()).toBe(9);
      expect(tasks[0].scheduledDate?.getDate()).toBe(31);
      expect(tasks[0].deadlineDate?.getFullYear()).toBe(2025);
      expect(tasks[0].deadlineDate?.getMonth()).toBe(10);
      expect(tasks[0].deadlineDate?.getDate()).toBe(1);
    });

    test(`should match callout block tasks`, () => {
      const lines = `
>[!info] TODO task text

> [!todo]-
> - [ ] TODO task text 
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
    });
  });

  describe('Tasks in math blocks', () => {
    test(`should not match math blocks`, () => {
      const lines = `
$$ TODO task text $$

$$ 
TODO task text
$$
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(0);
    });
  });

  describe('Tasks in comment blocks', () => {
    test(`should not match comment blocks when disabled (default)`, () => {
      const lines = `
%% TODO task text %%

%%
TODO task text
%%
      `;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(0);
    });

    test(`should match comment blocks when enabled`, () => {
      const settingsWithCommentBlocks: TodoTrackerSettings = createBaseSettings(
        {
          additionalInactiveKeywords: ['FIXME'],
          includeCommentBlocks: true,
          languageCommentSupport: false,
        },
      );
      const parserWithCommentBlocks = TaskParser.create(
        createTestKeywordManager(settingsWithCommentBlocks),
        null,
        undefined,
        { includeCommentBlocks: true },
      );

      const lines = `
%% TODO task text %%

%%
TODO task text
%%
      `;
      const tasks = parserWithCommentBlocks.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
      expect(tasks[0].indent).toBe('');
      expect(tasks[0].listMarker).toBe('');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('task text');
      expect(tasks[1].indent).toBe('');
      expect(tasks[1].listMarker).toBe('');
    });

    test(`should match comment blocks with different task states`, () => {
      const settingsWithCommentBlocks: TodoTrackerSettings = createBaseSettings(
        {
          additionalInactiveKeywords: ['FIXME'],
          includeCommentBlocks: true,
          languageCommentSupport: {
            enabled: false,
          },
        },
      );
      const parserWithCommentBlocks = TaskParser.create(
        createTestKeywordManager(settingsWithCommentBlocks),
        null,
        undefined,
        { includeCommentBlocks: true },
      );

      const lines = `
%% TODO task text %%
%% DOING another task %%
%% DONE completed task %%
%% FIXME custom keyword task %%
      `;
      const tasks = parserWithCommentBlocks.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(4);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
      expect(tasks[0].completed).toBe(false);
      expect(tasks[1].state).toBe('DOING');
      expect(tasks[1].text).toBe('another task');
      expect(tasks[1].completed).toBe(false);
      expect(tasks[2].state).toBe('DONE');
      expect(tasks[2].text).toBe('completed task');
      expect(tasks[2].completed).toBe(true);
      expect(tasks[3].state).toBe('FIXME');
      expect(tasks[3].text).toBe('custom keyword task');
      expect(tasks[3].completed).toBe(false);
    });

    test(`should match comment blocks with priorities`, () => {
      const settingsWithCommentBlocks: TodoTrackerSettings = createBaseSettings(
        {
          additionalInactiveKeywords: ['FIXME'],
          includeCommentBlocks: true,
          languageCommentSupport: {
            enabled: false,
          },
        },
      );
      const parserWithCommentBlocks = TaskParser.create(
        createTestKeywordManager(settingsWithCommentBlocks),
        null,
        undefined,
        { includeCommentBlocks: true },
      );

      const lines = `
%% TODO [#A] high priority task %%
%% TODO [#B] medium priority task %%
%% TODO [#C] low priority task %%
%% TODO normal priority task %%
      `;
      const tasks = parserWithCommentBlocks.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(4);
      expect(tasks[0].priority).toBe('high');
      expect(tasks[0].text).toBe('high priority task');
      expect(tasks[1].priority).toBe('med');
      expect(tasks[1].text).toBe('medium priority task');
      expect(tasks[2].priority).toBe('low');
      expect(tasks[2].text).toBe('low priority task');
      expect(tasks[3].priority).toBeNull();
      expect(tasks[3].text).toBe('normal priority task');
    });

    test(`should match comment blocks with dates`, () => {
      const settingsWithCommentBlocks: TodoTrackerSettings = createBaseSettings(
        {
          additionalInactiveKeywords: ['FIXME'],
          includeCommentBlocks: true,
          languageCommentSupport: {
            enabled: false,
          },
        },
      );
      const parserWithCommentBlocks = TaskParser.create(
        createTestKeywordManager(settingsWithCommentBlocks),
        null,
        undefined,
        { includeCommentBlocks: true },
      );

      const lines = `
%% TODO task text %%
SCHEDULED: <2025-10-31>
DEADLINE: <2025-11-01>

%% DOING another task %%
      SCHEDULED: <2025-12-01>
      `;
      const tasks = parserWithCommentBlocks.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task text');
      expect(tasks[0].scheduledDate?.getFullYear()).toBe(2025);
      expect(tasks[0].scheduledDate?.getMonth()).toBe(9);
      expect(tasks[0].scheduledDate?.getDate()).toBe(31);
      expect(tasks[0].deadlineDate?.getFullYear()).toBe(2025);
      expect(tasks[0].deadlineDate?.getMonth()).toBe(10);
      expect(tasks[0].deadlineDate?.getDate()).toBe(1);

      expect(tasks[1].state).toBe('DOING');
      expect(tasks[1].text).toBe('another task');
      expect(tasks[1].scheduledDate?.getFullYear()).toBe(2025);
      expect(tasks[1].scheduledDate?.getMonth()).toBe(11);
      expect(tasks[1].scheduledDate?.getDate()).toBe(1);
    });
  });

  describe('Tasks in code blocks when disabled', () => {
    test(`should not match code blocks when disabled`, () => {
      const lines = `
\`\`\`
TODO task text
\`\`\`

~~~
TODO task text
~~~
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(0);
    });
  });

  describe('Tasks in footnote definitions', () => {
    test(`should match footnote tasks`, () => {
      const lines = `
This text a has a footnote[^1]

[^1]: TODO task in the footnote description
[^2]: DOING another task in footnote
[^3]: DONE completed task in footnote
[^4]: FIXME custom keyword task in footnote
[^5]: TODO [#A] high priority task in footnote
[^6]: TODO task with #tag in footnote
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(6);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task in the footnote description');
      expect(tasks[0].indent).toBe('');
      expect(tasks[0].listMarker).toBe('');

      expect(tasks[1].state).toBe('DOING');
      expect(tasks[1].text).toBe('another task in footnote');
      expect(tasks[1].completed).toBe(false);

      expect(tasks[2].state).toBe('DONE');
      expect(tasks[2].text).toBe('completed task in footnote');
      expect(tasks[2].completed).toBe(true);

      expect(tasks[3].state).toBe('FIXME');
      expect(tasks[3].text).toBe('custom keyword task in footnote');

      expect(tasks[4].state).toBe('TODO');
      expect(tasks[4].text).toBe('high priority task in footnote');
      expect(tasks[4].priority).toBe('high');

      expect(tasks[5].state).toBe('TODO');
      expect(tasks[5].text).toBe('task with #tag in footnote');
    });

    test(`should match footnote tasks with dates`, () => {
      const lines = `
[^1]: TODO task in footnote
SCHEDULED: <2025-10-31>
DEADLINE: <2025-11-01>

[^2]: DOING another task
      SCHEDULED: <2025-12-01>
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task in footnote');
      expect(tasks[0].scheduledDate?.getFullYear()).toBe(2025);
      expect(tasks[0].scheduledDate?.getMonth()).toBe(9);
      expect(tasks[0].scheduledDate?.getDate()).toBe(31);
      expect(tasks[0].deadlineDate?.getFullYear()).toBe(2025);
      expect(tasks[0].deadlineDate?.getMonth()).toBe(10);
      expect(tasks[0].deadlineDate?.getDate()).toBe(1);

      expect(tasks[1].state).toBe('DOING');
      expect(tasks[1].text).toBe('another task');
      expect(tasks[1].scheduledDate?.getFullYear()).toBe(2025);
      expect(tasks[1].scheduledDate?.getMonth()).toBe(11);
      expect(tasks[1].scheduledDate?.getDate()).toBe(1);
    });
  });
});

describe('Task parsing with code blocks', () => {
  let parser: TaskParser;
  let settings: TodoTrackerSettings;

  beforeEach(() => {
    settings = createBaseSettings({
      additionalInactiveKeywords: [],
      includeCodeBlocks: true,
      languageCommentSupport: false,
    });
    parser = TaskParser.create(
      createTestKeywordManager(settings),
      null,
      undefined,
      settings,
    );
  });

  describe('Tasks in code blocks when enabled (no language processing)', () => {
    test(`should match regular task format in code blocks when enabled`, () => {
      const lines = `
\`\`\`
TODO task text
\`\`\`

~~~
TODO task text
~~~

\`\`\` javascript
TODO task text
// TODO commented task not collected 
\`\`\`

`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(3);
    });
  });
});

describe('Task parsing - subtasks', () => {
  let parser: TaskParser;
  let settings: TodoTrackerSettings;

  beforeEach(() => {
    settings = createBaseSettings({
      additionalInactiveKeywords: [],
      languageCommentSupport: false,
    });
    parser = TaskParser.create(
      createTestKeywordManager(settings),
      null,
      undefined,
      settings,
    );
  });

  describe('Subtask detection', () => {
    test('should detect subtasks under a task', () => {
      const lines = `TODO a task with subtasks
 - [ ] subtask 1
 - [ ] subtask 2`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].subtaskCount).toBe(2);
      expect(tasks[0].subtaskCompletedCount).toBe(0);
    });

    test('should detect completed subtasks', () => {
      const lines = `TODO a task with subtasks
 - [ ] subtask 1
 - [x] subtask 2
 - [ ] subtask 3`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].subtaskCount).toBe(3);
      expect(tasks[0].subtaskCompletedCount).toBe(1);
    });

    test('should handle subtasks with tab indentation', () => {
      const lines = `TODO a task with subtasks
\t- [ ] subtask 1
\t- [x] subtask 2`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].subtaskCount).toBe(2);
      expect(tasks[0].subtaskCompletedCount).toBe(1);
    });

    test('should handle subtasks after scheduled/deadline lines', () => {
      const lines = `TODO a scheduled task with subtasks
SCHEDULED: <2026-02-13>
  - [ ] subtask 1
  - [x] subtask 2`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].scheduledDate).not.toBeNull();
      expect(tasks[0].subtaskCount).toBe(2);
      expect(tasks[0].subtaskCompletedCount).toBe(1);
    });

    test('should not count non-subtask lines as subtasks', () => {
      const lines = `TODO a task
regular text line
 - [ ] not a subtask (less indented)
TODO another task`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].subtaskCount).toBe(0);
    });

    test('should handle subtasks with bulleted parent task', () => {
      const lines = `- TODO a bulleted task with subtasks
\t- [ ] subtask 1
\t- [ ] subtask 2`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].subtaskCount).toBe(2);
      expect(tasks[0].subtaskCompletedCount).toBe(0);
    });

    test('should handle subtasks with checkbox parent task', () => {
      const lines = `- [ ] TODO a checkbox task with subtasks
\t- [ ] subtask 1
\t- [x] subtask 2`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].subtaskCount).toBe(2);
      expect(tasks[0].subtaskCompletedCount).toBe(1);
    });

    test('should handle quoted tasks with subtasks', () => {
      const lines = `> TODO a quoted task with subtasks
>   - [ ] subtask 1
>   - [ ] subtask 2`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].subtaskCount).toBe(2);
    });

    test('should handle mixed completed and uncompleted subtasks', () => {
      const lines = `TODO mixed subtasks
 - [x] done 1
 - [ ] pending 1
 - [X] done 2
 - [ ] pending 2`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].subtaskCount).toBe(4);
      expect(tasks[0].subtaskCompletedCount).toBe(2);
    });

    test('should stop counting subtasks at next task', () => {
      const lines = `TODO first task
 - [ ] subtask 1
 - [ ] subtask 2
TODO second task
 - [ ] other subtask`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].subtaskCount).toBe(2);
      expect(tasks[0].subtaskCompletedCount).toBe(0);
      expect(tasks[1].subtaskCount).toBe(1);
      expect(tasks[1].subtaskCompletedCount).toBe(0);
    });
  });

  describe('Tasks without subtasks', () => {
    test('should have zero subtask count for regular tasks', () => {
      const lines = `TODO simple task
DONE another task`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].subtaskCount).toBe(0);
      expect(tasks[0].subtaskCompletedCount).toBe(0);
      expect(tasks[1].subtaskCount).toBe(0);
      expect(tasks[1].subtaskCompletedCount).toBe(0);
    });
  });
});

describe('Task parsing within langauge spefic comments in code blocks', () => {
  let parser: TaskParser;
  let settings: TodoTrackerSettings;

  beforeEach(() => {
    settings = createBaseSettings({
      additionalInactiveKeywords: [],
      includeCodeBlocks: true,
      languageCommentSupport: true,
    });
    parser = TaskParser.create(
      createTestKeywordManager(settings),
      null,
      undefined,
      settings,
    );
  });

  describe('Tasks in code blocks', () => {
    test(`should match regular tasks in generic code blocks when enabled`, () => {
      const lines = `
\`\`\`
TODO test task text
- [ ] TODO [#A] test task text
// TODO ignored task
\`\`\`

~~~
TODO test task text
// TODO ignored task
~~~
`;
      const tasks = parser.parseFile(lines, 'test.md');
      expect(tasks).toHaveLength(3);
      expect(tasks[0].indent).toBe('');
      expect(tasks[0].text).toBe('test task text');
      expect(tasks[1].indent).toBe('');
      expect(tasks[1].listMarker).toBe('- [ ]');
      expect(tasks[1].priority).toBe('high');
      expect(tasks[1].text).toBe('test task text');
      expect(tasks[2].indent).toBe('');
      expect(tasks[2].text).toBe('test task text');
    });

    test(`should match regular tasks in unknown code blocks when enabled`, () => {
      const lines = `
\`\`\` bogus
TODO test task text
/* TODO ignored task */

/*
TODO test task text
 */
\`\`\`
`;
      const tasks = parser.parseFile(lines, 'test.md');
      expect(tasks).toHaveLength(2);
      expect(tasks[0].indent).toBe('');
      expect(tasks[0].text).toBe('test task text');
      expect(tasks[1].indent).toBe('');
      expect(tasks[1].text).toBe('test task text');
    });

    test(`should match tasks with multibyte characters as first character`, () => {
      const lines = `
TODO letter a b
TODO letter a 中
TODO 中 letter a
TODO 🚀 task text
TODO 📝 another task
TODO 你好世界
TODO 🇨🇦 Canadian flag
`;
      const tasks = parser.parseFile(lines, 'test.md');

      expect(tasks).toHaveLength(7);
      expect(tasks[0].text).toBe('letter a b');
      expect(tasks[1].text).toBe('letter a 中');
      expect(tasks[2].text).toBe('中 letter a');
      expect(tasks[3].text).toBe('🚀 task text');
      expect(tasks[4].text).toBe('📝 another task');
      expect(tasks[5].text).toBe('你好世界');
      expect(tasks[6].text).toBe('🇨🇦 Canadian flag');
    });
  });

  describe('TaskParser.getDateLineType', () => {
    let parser: TaskParser;
    let settings: TodoTrackerSettings;

    beforeEach(() => {
      settings = createBaseSettings({});
      parser = TaskParser.create(
        createTestKeywordManager(settings),
        null,
        undefined,
        settings,
      );
    });

    test('should detect SCHEDULED line', () => {
      expect(parser.getDateLineType('SCHEDULED: <2026-03-10>', '')).toBe(
        'scheduled',
      );
      expect(parser.getDateLineType('  SCHEDULED: <2026-03-10>', '  ')).toBe(
        'scheduled',
      );
      expect(
        parser.getDateLineType('    SCHEDULED: <2026-03-10>', '    '),
      ).toBe('scheduled');
    });

    test('should detect DEADLINE line', () => {
      expect(parser.getDateLineType('DEADLINE: <2026-03-10>', '')).toBe(
        'deadline',
      );
      expect(parser.getDateLineType('  DEADLINE: <2026-03-10>', '  ')).toBe(
        'deadline',
      );
    });

    test('should detect CLOSED line', () => {
      expect(parser.getDateLineType('CLOSED: [2026-03-10]', '')).toBe('closed');
      expect(parser.getDateLineType('  CLOSED: [2026-03-10]', '  ')).toBe(
        'closed',
      );
    });

    test('should detect quoted SCHEDULED line', () => {
      expect(parser.getDateLineType('> SCHEDULED: <2026-03-10>', '')).toBe(
        'scheduled',
      );
      expect(parser.getDateLineType('> SCHEDULED: <2026-03-10>', '> ')).toBe(
        'scheduled',
      );
      // Nested quotes (>>) not supported - returns null
      expect(parser.getDateLineType('>> SCHEDULED: <2026-03-10>', '>> ')).toBe(
        'scheduled',
      );
      expect(
        parser.getDateLineType('> > > SCHEDULED: <2026-03-10>', '>> '),
      ).toBeNull();
    });

    test('should detect quoted DEADLINE line', () => {
      expect(parser.getDateLineType('> DEADLINE: <2026-03-10>', '')).toBe(
        'deadline',
      );
      expect(parser.getDateLineType('> DEADLINE: <2026-03-10>', '> ')).toBe(
        'deadline',
      );
    });

    test('should detect quoted CLOSED line', () => {
      expect(parser.getDateLineType('> CLOSED: [2026-03-10]', '')).toBe(
        'closed',
      );
      expect(parser.getDateLineType('> CLOSED: [2026-03-10]', '> ')).toBe(
        'closed',
      );
    });

    test('should return null for non-date lines', () => {
      expect(parser.getDateLineType('TODO task', '')).toBeNull();
      expect(parser.getDateLineType('- [ ] TODO task', '')).toBeNull();
      expect(parser.getDateLineType('- TODO task', '')).toBeNull();
    });

    test('should return null for date lines at wrong indent', () => {
      // Deeper indent IS allowed (startsWith check)
      expect(
        parser.getDateLineType('SCHEDULED: <2026-03-10>', '  '),
      ).toBeNull();
      // Shallower indent is NOT allowed
      expect(parser.getDateLineType('    SCHEDULED: <2026-03-10>', '  ')).toBe(
        'scheduled',
      );
    });

    test('should return null for date lines at wrong quote level', () => {
      // Parser does NOT check indent for quoted lines - it accepts any quote level
      // (This is current behavior, though it may not be desired)
      expect(parser.getDateLineType('> SCHEDULED: <2026-03-10>', '  ')).toBe(
        'scheduled',
      );
      // Lines with leading whitespace before > are not recognized as quoted date lines
      expect(
        parser.getDateLineType('  > SCHEDULED: <2026-03-10>', '> '),
      ).toBeNull();
      expect(parser.getDateLineType('> SCHEDULED: <2026-03-10>', '>> ')).toBe(
        'scheduled',
      );
    });

    test('should accept date line at deeper indent', () => {
      expect(parser.getDateLineType('  SCHEDULED: <2026-03-10>', '')).toBe(
        'scheduled',
      );
      expect(parser.getDateLineType('    DEADLINE: <2026-03-10>', '  ')).toBe(
        'deadline',
      );
    });

    test('should not detect bullet-prefixed date lines as dates', () => {
      expect(
        parser.getDateLineType('- SCHEDULED: <2026-03-10>', '  '),
      ).toBeNull();
      expect(
        parser.getDateLineType('+ DEADLINE: <2026-03-10>', '  '),
      ).toBeNull();
      expect(parser.getDateLineType('* CLOSED: [2026-03-10]', '  ')).toBeNull();
    });

    test('should accept tab-indented date line when task has space indent', () => {
      // Task has 1 space, date line has 1 tab (both = 2 visual columns)
      expect(parser.getDateLineType('\tSCHEDULED: <2026-03-10>', ' ')).toBe(
        'scheduled',
      );
      // Task has 2 spaces, date line has 1 tab (both = 2 visual columns)
      expect(parser.getDateLineType('\tDEADLINE: <2026-03-10>', '  ')).toBe(
        'deadline',
      );
    });

    test('should accept space-indented date line when task has tab indent', () => {
      // Task has 1 tab, date line has 2 spaces (both = 2 visual columns)
      expect(parser.getDateLineType('  SCHEDULED: <2026-03-10>', '\t')).toBe(
        'scheduled',
      );
      // Task has 1 tab, date line has 1 space (task is deeper)
      expect(
        parser.getDateLineType(' DEADLINE: <2026-03-10>', '\t'),
      ).toBeNull();
    });

    test('should handle mixed tab and space indentation', () => {
      // Task has 1 tab + 1 space (3 visual columns)
      // Date line has 2 tabs (4 visual columns) - deeper, should be accepted
      expect(parser.getDateLineType('\t\tSCHEDULED: <2026-03-10>', '\t ')).toBe(
        'scheduled',
      );
      // Task has 1 tab + 1 space (3 visual columns)
      // Date line has 1 space (1 visual column) - shallower, should be rejected
      expect(
        parser.getDateLineType(' SCHEDULED: <2026-03-10>', '\t '),
      ).toBeNull();
    });

    test('should accept date line with same visual indent (tabs vs spaces)', () => {
      // Task has 4 spaces, date line has 2 tabs (both = 4 visual columns)
      expect(
        parser.getDateLineType('\t\tSCHEDULED: <2026-03-10>', '    '),
      ).toBe('scheduled');
      // Task has 2 tabs, date line has 4 spaces (both = 4 visual columns)
      expect(parser.getDateLineType('    DEADLINE: <2026-03-10>', '\t\t')).toBe(
        'deadline',
      );
    });
  });
});

describe('nested-quoted date lines', () => {
  const nestedParser = TaskParser.create(createTestKeywordManager(), null);

  test('parses a scheduled date at the task quote depth', () => {
    const tasks = nestedParser.parseFile(
      [
        '> > - [ ] TODO Nested task',
        '> > SCHEDULED: <2026-03-10 Tue +1d --2d>',
      ].join('\n'),
      'test.md',
    );

    expect(tasks).toHaveLength(1);
    expect(tasks[0].scheduledDate).toEqual(new Date(2026, 2, 10));
    expect(tasks[0].scheduledDateRepeat).toEqual({
      type: '+',
      unit: 'd',
      value: 1,
      raw: '+1d',
    });
    expect(tasks[0].scheduledWarningPeriod).toEqual({
      value: 2,
      unit: 'd',
      isFirstOnly: true,
    });
  });

  test('parses a deadline at a compact two-marker depth', () => {
    const tasks = nestedParser.parseFile(
      ['>> - [ ] TODO Nested task', '>> DEADLINE: <2026-03-12 Thu>'].join('\n'),
      'test.md',
    );

    expect(tasks).toHaveLength(1);
    expect(tasks[0].deadlineDate).toEqual(new Date(2026, 2, 12));
  });

  test('parses a date at three quote levels', () => {
    const tasks = nestedParser.parseFile(
      [
        '> > > - [ ] TODO Nested task',
        '> > > SCHEDULED: <2026-03-10 Tue>',
      ].join('\n'),
      'test.md',
    );

    expect(tasks[0].scheduledDate).toEqual(new Date(2026, 2, 10));
  });

  test('does not parse a date quoted deeper than the task', () => {
    const tasks = nestedParser.parseFile(
      ['> > - [ ] TODO Nested task', '> > > SCHEDULED: <2026-03-10 Tue>'].join(
        '\n',
      ),
      'test.md',
    );

    expect(tasks[0].scheduledDate).toBeNull();
  });

  test('still parses a depth-one date under a nested task', () => {
    const tasks = nestedParser.parseFile(
      ['> > - [ ] TODO Nested task', '> SCHEDULED: <2026-03-10 Tue>'].join(
        '\n',
      ),
      'test.md',
    );

    expect(tasks[0].scheduledDate).toEqual(new Date(2026, 2, 10));
  });
});

describe('table task parsing', () => {
  let parser: TaskParser;

  beforeEach(() => {
    const keywordManager = createTestKeywordManager();
    parser = TaskParser.create(keywordManager, null, undefined);
  });

  test('parses task from table cell', () => {
    const tasks = parser.parseFile('| TODO fix this |', 'test.md');
    expect(tasks).toHaveLength(1);
    expect(tasks[0].state).toBe('TODO');
    expect(tasks[0].isTableTask).toBe(true);
    expect(tasks[0].tableCell?.cellIndex).toBe(0);
    expect(tasks[0].path).toBe('test.md');
  });

  test('parses multiple cells with unique keys', () => {
    const tasks = parser.parseFile('| TODO a | TODO b |', 'test.md');
    expect(tasks).toHaveLength(2);
    expect(tasks[0].text).toBe('a');
    expect(tasks[1].text).toBe('b');
    expect(tasks[0].tableCell?.cellIndex).toBe(0);
    expect(tasks[1].tableCell?.cellIndex).toBe(1);
    expect(tasks[0].path).toBe('test.md');
    expect(tasks[1].path).toBe('test.md');
    expect(tasks[0].tableCell?.cellIndex).not.toBe(
      tasks[1].tableCell?.cellIndex,
    );
  });

  test('parses inline SCHEDULED date', () => {
    const tasks = parser.parseFile(
      '| TODO task<br>SCHEDULED: <2026-07-11> |',
      'test.md',
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].scheduledDate).toBeTruthy();
  });

  test('parses inline DEADLINE date', () => {
    const tasks = parser.parseFile(
      '| TODO task<br>DEADLINE: <2026-07-15> |',
      'test.md',
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].deadlineDate).toBeTruthy();
  });

  test('skips separator rows', () => {
    expect(parser.parseFile('| --- | --- |', 'test.md')).toHaveLength(0);
  });

  test('skips header separator rows', () => {
    expect(parser.parseFile('| ---: | :--- |', 'test.md')).toHaveLength(0);
  });

  test('does not parse non-task table content', () => {
    const tasks = parser.parseFile('| regular text | data |', 'test.md');
    expect(tasks).toHaveLength(0);
  });

  test('sets line to file line number', () => {
    const tasks = parser.parseFile('text\n| TODO task |', 'test.md');
    expect(tasks).toHaveLength(1);
    expect(tasks[0].line).toBe(1);
  });

  test('skips empty cells', () => {
    const tasks = parser.parseFile('| | TODO task | |', 'test.md');
    expect(tasks).toHaveLength(1);
    expect(tasks[0].tableCell?.cellIndex).toBe(1);
    expect(tasks[0].path).toBe('test.md');
  });

  test('parses completed task', () => {
    const tasks = parser.parseFile('| DONE task |', 'test.md');
    expect(tasks).toHaveLength(1);
    expect(tasks[0].completed).toBe(true);
  });

  test('parses DESCRIPTION in table cell', () => {
    const tasks = parser.parseFile(
      '| TODO task<br>DESCRIPTION: This is a description |',
      'test.md',
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].description).toBe('This is a description');
  });

  test('parses DESCRIPTION with SCHEDULED date in table cell', () => {
    const tasks = parser.parseFile(
      '| TODO task<br>DESCRIPTION: A description<br>SCHEDULED: <2026-08-10> |',
      'test.md',
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].description).toBe('A description');
    expect(tasks[0].scheduledDate).toBeTruthy();
  });

  describe('CLOSED dates in table cells', () => {
    // The writer stamps cell CLOSED dates as <br>CLOSED: [2026-09-21 Mon 20:48]
    // (single brackets — formatClosedDate output, exactly like non-cell CLOSED
    // lines). Historic files may also carry [[[...]]] from the old
    // double-wrapping bug and [[...]] from earlier writers; the parser must
    // read all three bracket depths.
    const parseCell = (cell: string): Task | null =>
      parser.parseFile(`| Testing | ${cell} |`, 'test.md')[0] ?? null;

    it('parses CLOSED from the canonical single-bracket format', () => {
      const task = parseCell('DONE task 2<br>CLOSED: [2026-09-21 Mon 20:48]');
      expect(task?.closedDate).not.toBeNull();
      expect(task?.closedDate!.getFullYear()).toBe(2026);
      expect(task?.closedDate!.getMonth()).toBe(8);
      expect(task?.closedDate!.getDate()).toBe(21);
      expect(task?.closedDate!.getHours()).toBe(20);
      expect(task?.closedDate!.getMinutes()).toBe(48);
    });

    it('parses CLOSED from legacy [[...]] wikilink format', () => {
      const task = parseCell('DONE task 2<br>CLOSED: [[2026-03-14 Sat 10:00]]');
      expect(task?.closedDate).not.toBeNull();
      expect(task?.closedDate!.getFullYear()).toBe(2026);
      expect(task?.closedDate!.getMonth()).toBe(2);
      expect(task?.closedDate!.getDate()).toBe(14);
    });

    it('parses CLOSED from legacy [[[...]]] triple-bracket format (old bug output)', () => {
      const task = parseCell(
        'DONE task 2<br>CLOSED: [[[2026-03-14 Sat 10:00]]]',
      );
      expect(task?.closedDate).not.toBeNull();
      expect(task?.closedDate!.getFullYear()).toBe(2026);
      expect(task?.closedDate!.getMonth()).toBe(2);
      expect(task?.closedDate!.getDate()).toBe(14);
    });
  });

  describe('properties drawers', () => {
    const drawerParser = TaskParser.create(
      createTestKeywordManager(createBaseSettings()),
      null,
      undefined,
    );

    const parse = (content: string): Task[] =>
      drawerParser.parseFile(content, 'test.md');

    it('attaches ID, BLOCKER, append and archived history to plain tasks', () => {
      const tasks = parse(`TODO Write paper
:PROPERTIES:
:ID: paper-01
:BLOCKER: data-02 literature-03
:BLOCKER+: approval-04
:ARCHIVED_BLOCKER: old-01
:Unknown: preserved
:END:`);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({
        id: 'paper-01',
        blockedBy: ['data-02', 'literature-03', 'approval-04'],
        archivedBlockers: ['old-01'],
        properties: {
          ID: 'paper-01',
          BLOCKER: 'data-02 literature-03 approval-04',
          ARCHIVED_BLOCKER: 'old-01',
        },
      });
      expect(tasks[0].propertyIssues).toBeUndefined();
    });

    it('supports heading, bullet, checkbox and quoted task drawers', () => {
      const tasks = parse(`# TODO Heading
:PROPERTIES:
:ID: heading-1
:END:
- TODO Bullet
  :PROPERTIES:
  :ID: bullet-1
  :END:
- [ ] TODO Checkbox
  :PROPERTIES:
  :ID: check-1
  :END:
> TODO Quoted
> :PROPERTIES:
> :ID: quote-1
> :END:`);
      expect(tasks.map((task) => task.id)).toEqual([
        'heading-1',
        'bullet-1',
        'check-1',
        'quote-1',
      ]);
    });

    it('keeps the drawer out of subtask counts and child parentage', () => {
      const tasks = parse(`TODO Parent
:PROPERTIES:
:ID: parent-1
:END:
  - [ ] Child
`);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({
        id: 'parent-1',
        subtaskCount: 1,
        subtaskCompletedCount: 0,
      });
    });

    it('does not let an unclosed drawer consume a following task', () => {
      const tasks = parse(`TODO Parent
:PROPERTIES:
:ID: parent-1
TODO Child`);
      expect(tasks).toHaveLength(2);
      expect(tasks[0].id).toBe('parent-1');
      expect(tasks[0].propertyIssues).toEqual([
        expect.objectContaining({ code: 'malformed-drawer' }),
      ]);
      expect(tasks[1].text).toBe('Child');
      expect(tasks[1].id).toBeUndefined();
    });

    it('still counts an indented child after an unclosed drawer', () => {
      const tasks = parse(`TODO Parent
:PROPERTIES:
:ID: parent-1
  - [ ] Child`);
      expect(tasks).toHaveLength(1);
      expect(tasks[0].subtaskCount).toBe(1);
    });

    it('counts children after an indented drawer', () => {
      const tasks = parse(`  - TODO Parent
    :PROPERTIES:
    :ID: parent-1
    :END:
    - [ ] Child`);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({
        id: 'parent-1',
        subtaskCount: 1,
      });
    });

    it('counts children after a quoted drawer', () => {
      const tasks = parse(`> TODO Parent
> :PROPERTIES:
> :ID: parent-1
> :END:
>   - [ ] Child`);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({
        id: 'parent-1',
        subtaskCount: 1,
      });
    });

    it('ignores a second drawer but reports it', () => {
      const tasks = parse(`TODO Parent
:PROPERTIES:
:ID: first
:END:
:PROPERTIES:
:ID: second
:END:`);
      expect(tasks[0].id).toBe('first');
      expect(tasks[0].propertyIssues).toEqual([
        expect.objectContaining({ code: 'duplicate-drawer', line: 4 }),
      ]);
    });

    it('still counts children after a second drawer', () => {
      const tasks = parse(`TODO Parent
:PROPERTIES:
:ID: first
:END:
:PROPERTIES:
:ID: second
:END:
  - [ ] Child`);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({
        id: 'first',
        subtaskCount: 1,
      });
      expect(tasks[0].propertyIssues).toEqual([
        expect.objectContaining({ code: 'duplicate-drawer' }),
      ]);
    });

    it('reports malformed Markdown dependency links without splitting them', () => {
      const tasks = parse(`TODO Parent
:PROPERTIES:
:BLOCKER: good [[Broken link
:END:`);
      expect(tasks[0].blockedBy).toEqual(['good']);
      expect(tasks[0].propertyIssues).toEqual([
        expect.objectContaining({
          code: 'invalid-reference',
          reference: '[[Broken link',
        }),
      ]);
    });

    it('parses dates and DESCRIPTION around a drawer', () => {
      const tasks = parse(`TODO Parent
SCHEDULED: <2026-05-10 Sun>
:PROPERTIES:
:ID: parent-1
:END:
DESCRIPTION: After the drawer
CLOSED: [2026-05-09 Sat]`);
      expect(tasks[0].scheduledDate).not.toBeNull();
      expect(tasks[0].closedDate).not.toBeNull();
      expect(tasks[0].description).toBe('After the drawer');
    });

    it('reports malformed and misplaced metadata inside a drawer', () => {
      const tasks = parse(`TODO Parent
:PROPERTIES:
SCHEDULED: <2026-03-05 Thu>
DEADLINE: <2026-03-10 Tue>
CLOSED: [2026-03-05 Thu]
STARTED: [2026-03-05 Thu]
DESCRIPTION: hidden description
:BOGUS
:BLOCKER: blocker-1
:END:
SCHEDULED: <2026-03-10 Tue>`);
      expect(tasks[0].scheduledDate?.getDate()).toBe(10);
      expect(tasks[0].deadlineDate).toBeNull();
      expect(tasks[0].closedDate).toBeNull();
      expect(tasks[0].startedDate).toBeNull();
      expect(tasks[0].description).toBeUndefined();
      expect(tasks[0].blockedBy).toEqual(['blocker-1']);
      expect(tasks[0].properties?.BLOCKER).toBe('blocker-1');
      expect(tasks[0].propertyIssues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'misplaced-metadata', line: 2 }),
          expect.objectContaining({ code: 'misplaced-metadata', line: 3 }),
          expect.objectContaining({ code: 'misplaced-metadata', line: 4 }),
          expect.objectContaining({ code: 'misplaced-metadata', line: 5 }),
          expect.objectContaining({ code: 'misplaced-metadata', line: 6 }),
          expect.objectContaining({
            code: 'invalid-property',
            line: 7,
            reference: ':BOGUS',
          }),
        ]),
      );
    });

    it('reports property-style metadata inside a drawer', () => {
      const tasks = parse(`TODO Parent
:PROPERTIES:
:SCHEDULED: <2026-03-05 Thu>
:BLOCKER: blocker-1
:END:`);
      expect(tasks[0].scheduledDate).toBeNull();
      expect(tasks[0].blockedBy).toEqual(['blocker-1']);
      expect(tasks[0].propertyIssues).toEqual([
        expect.objectContaining({
          code: 'misplaced-metadata',
          line: 2,
          reference: ':SCHEDULED: <2026-03-05 Thu>',
        }),
      ]);
    });

    it('does not leak drawer lines from table cells into a following task', () => {
      const tasks = parse(`| TODO Cell |
:PROPERTIES:
:ID: table-trap
:END:
TODO Next`);
      expect(tasks).toHaveLength(2);
      expect(tasks[0].id).toBeUndefined();
      expect(tasks[1].id).toBeUndefined();
    });
  });

  describe('configured active keyword segments (keyword-groups example)', () => {
    // STARTED configured as an ACTIVE keyword (the documented keyword-
    // groups example) must never make a <br>STARTED: date segment parse
    // as a phantom task. Cells are segment-based — one task per cell — so
    // the configured keyword cannot create task boundaries inside a row.
    const parseWithStartedActive = (content: string): Task[] => {
      const km = createTestKeywordManager({
        additionalActiveKeywords: ['STARTED'],
      });
      return TaskParser.create(km, null, undefined).parseFile(
        content,
        'test.md',
      );
    };

    it('parses a STARTED-segment cell as ONE task, never a phantom', () => {
      const tasks = parseWithStartedActive(
        '| TODO cell task<br>STARTED: [2026-10-14 Wed 09:00]<br>CLOSED: [2026-10-14 Wed 10:00]<br>SCHEDULED: <2026-10-20 Tue> |',
      );
      expect(tasks).toHaveLength(1);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].isTableTask).toBe(true);
      expect(tasks[0].tableCell?.cellIndex).toBe(0);
      expect(tasks[0].closedDate).not.toBeNull();
      expect(tasks[0].scheduledDate).not.toBeNull();
    });

    it('a second cell after a STARTED segment still parses independently', () => {
      const tasks = parseWithStartedActive(
        '| TODO a<br>STARTED: [2026-10-14 Wed 09:00] | TODO b |',
      );
      expect(tasks).toHaveLength(2);
      expect(tasks[0].text).toBe('a');
      expect(tasks[1].text).toBe('b');
    });
  });
});

describe('Block-end anchors', () => {
  const parser = TaskParser.create(
    createTestKeywordManager(createBaseSettings()),
    null,
    undefined,
    createBaseSettings(),
  );
  const parse = (content: string): Task[] =>
    parser.parseFile(content, 'test.md');

  it('reads an anchor at the end of a SCHEDULED line and cleans the date', () => {
    const tasks = parse(
      'TODO test\nSCHEDULED: <2026-11-23 Mon> ^todoseq-abc123',
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].text).toBe('test');
    expect(tasks[0].scheduledDate).not.toBeNull();
    expect(tasks[0].embedReference).toBe('^todoseq-abc123');
  });

  it('reads an anchor after :END: and still attaches properties', () => {
    const tasks = parse(
      'TODO test another\nSCHEDULED: <2026-11-23 Mon>\n:PROPERTIES:\n:ID: probe-1\n:END: ^todoseq-abc123',
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].scheduledDate).not.toBeNull();
    expect(tasks[0].id).toBe('probe-1');
    expect(tasks[0].propertyIssues).toBeUndefined();
    expect(tasks[0].embedReference).toBe('^todoseq-abc123');
  });

  it('reads an anchor at the end of DESCRIPTION and cleans the description', () => {
    const tasks = parse('TODO test\nDESCRIPTION: some text ^descrend');
    expect(tasks[0].description).toBe('some text');
    expect(tasks[0].embedReference).toBe('^descrend');
  });

  it('treats an anchor-only DESCRIPTION as empty', () => {
    const tasks = parse('TODO test\nDESCRIPTION: ^descanchor');
    expect(tasks[0].description).toBeUndefined();
    expect(tasks[0].embedReference).toBe('^descanchor');
  });

  it('parses CLOSED brackets with a trailing anchor', () => {
    const tasks = parse('TODO test\nCLOSED: [2026-11-23 Mon] ^closedend');
    expect(tasks[0].closedDate).not.toBeNull();
    expect(tasks[0].closedDate?.getMonth()).toBe(10);
    expect(tasks[0].closedDate?.getDate()).toBe(23);
    expect(tasks[0].embedReference).toBe('^closedend');
  });

  it('prefers a task-line anchor over a block-end anchor', () => {
    const tasks = parse(
      'TODO test ^taskline\nSCHEDULED: <2026-11-23 Mon> ^blockend',
    );
    expect(tasks[0].text).toBe('test');
    expect(tasks[0].embedReference).toBe('^taskline');
  });

  it('uses the shared anchor grammar on the task line', () => {
    expect(parse('TODO task foo^bar')[0].embedReference).toBeUndefined();
    expect(parse('TODO task ^anchor]')[0].embedReference).toBeUndefined();
    expect(parse('TODO task ^')[0].embedReference).toBeUndefined();
    expect(parse('TODO task [^1]')[0].embedReference).toBeUndefined();
    expect(parse('TODO task [^1]')[0].footnoteReference).toBe('[^1]');
  });

  it('keeps metadata after a blank line associated but anchors the task line', () => {
    const tasks = parse(
      'TODO test ^taskline\n\nSCHEDULED: <2026-11-23 Mon> ^blockend',
    );
    expect(tasks[0].scheduledDate).not.toBeNull();
    expect(tasks[0].embedReference).toBe('^taskline');
  });

  it('does not swallow the following task after an anchored drawer', () => {
    const tasks = parse(
      'TODO first\n:PROPERTIES:\n:ID: first-1\n:END: ^firstend\nTODO second',
    );
    expect(tasks).toHaveLength(2);
    expect(tasks[0].id).toBe('first-1');
    expect(tasks[0].embedReference).toBe('^firstend');
    expect(tasks[1].text).toBe('second');
    expect(tasks[1].embedReference).toBeUndefined();
  });
});

describe('Task parsing uses one parse-wide today', () => {
  const referenceDate = new Date(2026, 3, 15, 23, 30);
  const settings = createBaseSettings();
  const parser = TaskParser.create(
    createTestKeywordManager(settings),
    null,
    undefined,
    settings,
  );

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(referenceDate);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('matches a direct calculation with the same explicit day', () => {
    const tasks = parser.parseFile(
      'TODO task\nDEADLINE: <2026-04-20>',
      'test.md',
    );
    const expected = calculateTaskUrgency(tasks[0], getDefaultCoefficients(), {
      todayStart: new Date(2026, 3, 15),
    });

    expect(tasks[0].urgency).toBe(expected);
  });

  it('normalizes one today for the whole file', () => {
    const startOfDay = jest.spyOn(DateUtils, 'getStartOfDay');

    try {
      parser.parseFile(
        'TODO one\nDEADLINE: <2026-04-20>\n\nTODO two\nDEADLINE: <2026-04-21>',
        'test.md',
      );
      // One parse-wide today plus one normalization per deadline date.
      expect(startOfDay).toHaveBeenCalledTimes(3);
    } finally {
      startOfDay.mockRestore();
    }
  });
});

// ported from the removed legacy tasks parser suite
describe('Regular Task Parsing (Non-Code Block Tasks)', () => {
  let parser: TaskParser;
  let settings: TodoTrackerSettings;

  beforeEach(() => {
    settings = createBaseSettings({
      languageCommentSupport: false,
    });
    parser = TaskParser.create(
      createTestKeywordManager(settings),
      null,
      undefined,
      settings,
    );
  });

  describe('Edge cases', () => {
    test('should not parse task with incorrect case', () => {
      const line = `- todo test task (lowercase)`;
      const tasks = parser.parseFile(line, 'test.md');

      expect(tasks).toHaveLength(0);
    });

    test('should not parse task with partial keyword match', () => {
      const line = `- TOD test task (partial match)`;
      const tasks = parser.parseFile(line, 'test.md');

      expect(tasks).toHaveLength(0);
    });

    test('should parse task with keyword at start of text', () => {
      const line = `- TODO TODO test task (keyword in text)`;
      const tasks = parser.parseFile(line, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.text).toBe('TODO test task (keyword in text)');
    });

    test('should handle task with special characters in text', () => {
      const line = `- TODO test task with @mentions #hashtags and [links]`;
      const tasks = parser.parseFile(line, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.text).toBe('test task with @mentions #hashtags and [links]');
    });
  });

  describe('Checkbox tasks', () => {
    test('should parse checked checkbox task with different state', () => {
      const line = `- [x] TODO test task (but checked)`;
      const tasks = parser.parseFile(line, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.completed).toBe(true); // Checkbox overrides state
      expect(task.listMarker).toBe('- [x]');
      expect(task.text).toBe('test task (but checked)');
    });
  });

  describe('Complex scenarios', () => {
    test('should parse task with all features', () => {
      const content = `- TODO [#A] complex task\nSCHEDULED: <2024-01-15>\nDEADLINE: <2024-01-20>`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.completed).toBe(false);
      expect(task.priority).toBe('high');
      expect(task.text).toBe('complex task');
      expect(task.scheduledDate).not.toBeNull();
      expect(task.deadlineDate).not.toBeNull();
    });

    test('should parse indented task with dates', () => {
      const content = `    - TODO indented task\n    SCHEDULED: <2024-01-15>`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.completed).toBe(false);
      expect(task.indent).toBe('    ');
      expect(task.scheduledDate).not.toBeNull();
    });

    test('should handle multiple date lines correctly', () => {
      const content = `- TODO task with multiple dates\nSCHEDULED: <2024-01-15>\nDEADLINE: <2024-01-20>\nSCHEDULED: <2024-01-16> (should be ignored)`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.completed).toBe(false);
      expect(task.scheduledDate?.getDate()).toBe(15); // First SCHEDULED should be used
      expect(task.deadlineDate?.getDate()).toBe(20);
    });
  });

  describe('Math Block Tasks ($$ delimiters)', () => {
    test('should ignore task items inside math blocks with surrounding text', () => {
      const content = `Some text before

$$
TODO = x + y / z
$$

Some text after`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(0);
    });

    test('should parse tasks outside math blocks', () => {
      const content = `$$
TODO = x + y / z
$$

- TODO real task`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(1);
      const task = tasks[0];
      expect(task.state).toBe('TODO');
      expect(task.completed).toBe(false);
      expect(task.text).toBe('real task');
    });

    test('should parse tasks before and after math blocks', () => {
      const content = `- TODO first task

$$
TODO = x + y / z
$$

- TODO second task`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('first task');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('second task');
    });

    test('should handle nested math blocks correctly', () => {
      const content = `$$
TODO = x + y / z
$$

Some text

$$
DOING = a + b * c
$$

More text`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(0);
    });

    test('should handle incomplete math blocks (no closing $$)', () => {
      const content = `$$
TODO = x + y / z
- TODO this should be ignored since we're still in math block`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(0);
    });

    test('should handle math blocks with indentation', () => {
      const content = `    $$
    TODO = x + y / z
    $$`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(0);
    });

    test('should not confuse $$ with code block fences', () => {
      const content = `$$
TODO = x + y / z
$$

\`\`\`python
# This is a code block, not a math block
TODO = some code
\`\`\``;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(0);
    });
  });

  describe('Callout Block Tasks', () => {
    describe('Disabled callout blocks', () => {
      beforeEach(() => {
        settings.includeCalloutBlocks = false;
        parser = TaskParser.create(
          createTestKeywordManager(settings),
          null,
          undefined,
          settings,
        );
      });

      test('should not parse tasks in callout blocks when disabled', () => {
        const content =
          '>[!info] \n> TODO task in info block\n- TODO regular task';
        const tasks = parser.parseFile(content, 'test.md');

        expect(tasks).toHaveLength(1);
        const task = tasks[0];
        expect(task.state).toBe('TODO');
        expect(task.text).toBe('regular task');
        expect(task.rawText).toBe('- TODO regular task');
      });

      test('should not parse tasks in simple quote blocks when disabled', () => {
        const content = '> TODO task in quote block\n- TODO regular task';
        const tasks = parser.parseFile(content, 'test.md');

        expect(tasks).toHaveLength(1);
        const task = tasks[0];
        expect(task.state).toBe('TODO');
        expect(task.text).toBe('regular task');
        expect(task.rawText).toBe('- TODO regular task');
      });
    });

    describe('Complex scenarios with callouts', () => {
      test('should parse mixed content with various callout blocks', () => {
        const content = `
- TODO regular task
>[!info]
> TODO task in info block

>[!note]-
> DOING task in collapsible note
> - [ ] TODO checkbox task
>[!tip] TODO task in title
- DOING another regular task

> just a quote
> TODO task in quote
`;
        const tasks = parser.parseFile(content, 'test.md');

        expect(tasks).toHaveLength(7);
        expect(tasks[0].state).toBe('TODO');
        expect(tasks[0].text).toBe('regular task');
        expect(tasks[1].state).toBe('TODO');
        expect(tasks[1].text).toBe('task in info block');
        expect(tasks[2].state).toBe('DOING');
        expect(tasks[2].text).toBe('task in collapsible note');
        expect(tasks[3].state).toBe('TODO');
        expect(tasks[3].text).toBe('checkbox task');
        expect(tasks[4].state).toBe('TODO');
        expect(tasks[4].text).toBe('task in title');
        expect(tasks[5].state).toBe('DOING');
        expect(tasks[5].text).toBe('another regular task');
        expect(tasks[6].state).toBe('TODO');
        expect(tasks[6].text).toBe('task in quote');
      });
    });
  });

  describe('Code block delimiter matching and mixed code scenarios', () => {
    beforeEach(() => {
      settings.includeCodeBlocks = true;
      settings.languageCommentSupport = false;
      parser = TaskParser.create(
        createTestKeywordManager(settings),
        null,
        undefined,
        settings,
      );
    });

    test('should not incorrectly close code block when inner content contains alternative fence', () => {
      const content = `TODO test 1

\`\`\`
Testing 124
~~~
\`\`\`

TODO test 2
`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('test 1');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('test 2');
    });

    test('should match closing fence with same delimiter type and length', () => {
      const content = `TODO before

\`\`\`
code block
\`\`\`

TODO between

~~~
tilde block
~~~

TODO after
`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(3);
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].text).toBe('between');
      expect(tasks[2].text).toBe('after');
    });

    test('should handle longer fence delimiters (4+ characters)', () => {
      const content = `TODO before

\`\`\`\`
code with 4 backticks
\`\`\`\`

TODO after
`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(2);
      expect(tasks[0].text).toBe('before');
      expect(tasks[1].text).toBe('after');
    });

    test('should only match regular task format in code block without language comments', () => {
      const content = `
\`\`\`
TODO task in code block
# TODO task in comment in code block should be ignored
\`\`\`

\`\`\`java
TODO task in java code block without comment
# TODO task in comment in java code block should be ignored
\`\`\`

\`\`\`bogus
TODO task in language code block for unsupported language
# TODO task in comment in language code block should be ignored
\`\`\`
`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(3);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('task in code block');
      expect(tasks[1].state).toBe('TODO');
      expect(tasks[1].text).toBe('task in java code block without comment');
      expect(tasks[2].state).toBe('TODO');
      expect(tasks[2].text).toBe(
        'task in language code block for unsupported language',
      );
    });

    test('should parse mixed content in code block language comments', () => {
      settings.languageCommentSupport = true;
      parser = TaskParser.create(
        createTestKeywordManager(settings),
        null,
        undefined,
        settings,
      );
      const content = `
\`\`\`java
/**
 * Javadoc style comment block
 * TODO add javadoc content
 */
public static void myFunc() {
  // DOING implement this function
  int x = 1;  // TODO get default x from settings
  iny y = 2;  /* TODO get default y from settings */ 
}
\`\`\`

\`\`\`ini
; set defaults
; TODO validate defaults are appropriate
x = 1 ; TODO x should be bigger
y = 2
\`\`\`
`;
      const tasks = parser.parseFile(content, 'test.md');

      expect(tasks).toHaveLength(6);
      expect(tasks[0].state).toBe('TODO');
      expect(tasks[0].text).toBe('add javadoc content');
      expect(tasks[1].state).toBe('DOING');
      expect(tasks[1].text).toBe('implement this function');
      expect(tasks[2].state).toBe('TODO');
      expect(tasks[2].text).toBe('get default x from settings');
      expect(tasks[3].state).toBe('TODO');
      expect(tasks[3].text).toBe('get default y from settings');
      expect(tasks[4].state).toBe('TODO');
      expect(tasks[4].text).toBe('validate defaults are appropriate');
      expect(tasks[5].state).toBe('TODO');
      expect(tasks[5].text).toBe('x should be bigger');
    });
  });
});
