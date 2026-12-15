import type { UiDiagram, WidgetExpression, WidgetSpec, WidgetValue } from '@ai-chat/contracts';

const read = (key: string) => ({ type: 'read', key }) as const;
const literal = (value: WidgetValue) => ({ type: 'literal', value }) as const;
const expression = (...tokens: WidgetExpression) => tokens;

export const calculator: WidgetSpec = {
  title: 'Cost calculator',
  summary:
    'Adjust quantity, unit price, and the service fee to compare the total against a budget.',
  state: [
    { key: 'quantity', type: 'number', min: 1, max: 10, initial: 2 },
    { key: 'price', type: 'number', min: 5, max: 25, initial: 10 },
    { key: 'fee', type: 'number', min: 0, max: 100, initial: 0 },
    {
      key: 'budget',
      type: 'choice',
      initial: 50,
      options: [
        { value: 50, label: 'Standard (50 USD)' },
        { value: 100, label: 'Extended (100 USD)' },
      ],
    },
  ],
  derived: [
    {
      key: 'total',
      value: [
        read('quantity'),
        read('price'),
        { type: 'op', op: '*' },
        read('fee'),
        { type: 'op', op: '+' },
      ],
    },
  ],
  nodes: [
    { id: 'inputs', type: 'group', label: 'Inputs' },
    { id: 'quantity_input', parent: 'inputs', type: 'slider', label: 'Quantity', key: 'quantity' },
    { id: 'fee_input', parent: 'inputs', type: 'number_input', label: 'Service fee', key: 'fee' },
    {
      id: 'price_input',
      parent: 'inputs',
      type: 'slider',
      label: 'Unit price',
      key: 'price',
      step: 5,
    },
    { id: 'budget_input', parent: 'inputs', type: 'choice', label: 'Budget', key: 'budget' },
    { id: 'details', type: 'group', layout: 'tabs', label: 'Estimate details' },
    { id: 'costs', parent: 'details', type: 'group', label: 'Breakdown' },
    { id: 'overview', parent: 'costs', type: 'group', layout: 'columns', label: 'Overview' },
    {
      id: 'estimate',
      parent: 'overview',
      type: 'metric',
      label: 'Estimated total',
      value: [read('total')],
      suffix: 'USD',
    },
    {
      id: 'breakdown',
      parent: 'overview',
      type: 'data_table',
      label: 'Cost breakdown',
      headers: ['Item', 'USD'],
      rows: [
        ['Items × price', [read('quantity'), read('price'), { type: 'op', op: '*' }]],
        ['Service fee', [read('fee')]],
        ['Total', [read('total')]],
        ['Budget', [read('budget')]],
      ],
    },
    { id: 'assumptions', parent: 'details', type: 'group', label: 'Assumptions' },
    {
      id: 'notes',
      parent: 'assumptions',
      type: 'group',
      layout: 'accordion',
      label: 'Calculation notes',
    },
    { id: 'formula', parent: 'notes', type: 'group', label: 'Formula' },
    {
      id: 'formula_text',
      parent: 'formula',
      type: 'text',
      text: 'Multiply the quantity by the unit price, then add the service fee.',
    },
    { id: 'scope', parent: 'notes', type: 'group', label: 'Scope' },
    {
      id: 'scope_text',
      parent: 'scope',
      type: 'text',
      text: 'This estimate does not include taxes or shipping.',
    },
    {
      id: 'budget_chart',
      type: 'chart',
      label: 'Budget comparison',
      style: 'bar',
      points: [
        { label: 'Total', value: [read('total')] },
        { label: 'Budget', value: [read('budget')] },
      ],
    },
    {
      id: 'warning',
      type: 'text',
      text: 'Above budget.',
      when: [read('total'), read('budget'), { type: 'op', op: '>' }],
    },
    { id: 'reset', type: 'reset', label: 'Reset calculator' },
  ],
};

export const costScatter: WidgetSpec = {
  title: 'Cost by order size',
  summary: 'Compare the current order against a single-item reference.',
  state: [{ key: 'order_size', type: 'number', min: 1, max: 10, initial: 2 }],
  nodes: [
    { id: 'size_input', type: 'slider', label: 'Order size', key: 'order_size' },
    {
      id: 'cost_scatter',
      type: 'chart',
      label: 'Quantity (x) and cost in USD (y)',
      style: 'scatter',
      points: [
        {
          label: 'Estimate',
          x: [read('order_size')],
          value: [read('order_size'), literal(10), { type: 'op', op: '*' }],
        },
        { label: 'Reference', x: [literal(1)], value: [literal(10)] },
      ],
    },
  ],
};

export const handover: WidgetSpec = {
  title: 'Release handover',
  summary: 'Follow a sample deployment from staging to verification.',
  state: [{ key: 'phase', type: 'number', initial: 1, min: 1, max: 3 }],
  nodes: [
    { id: 'phase_input', type: 'slider', label: 'Handover step', key: 'phase' },
    {
      id: 'facts',
      type: 'key_value',
      label: 'Release facts',
      items: [
        { label: 'Environment', value: 'Staging' },
        { label: 'Phase', value: [read('phase')] },
      ],
    },
    {
      id: 'flow',
      type: 'timeline',
      label: 'Handover steps',
      appearance: 'steps',
      current: [read('phase')],
      items: [
        { id: 'stage', label: 'Stage package', detail: 'Make the candidate available for review.' },
        {
          id: 'approve',
          label: 'Review changes',
          detail: 'Confirm the release notes agree with the candidate.',
        },
        { id: 'verify', label: 'Verify release', detail: 'Record the final smoke-check results.' },
      ],
    },
    {
      id: 'ready_badge',
      type: 'badge',
      label: 'Ready for verification',
      tone: 'success',
      when: [read('phase'), literal(3), { type: 'op', op: 'eq' }],
    },
    {
      id: 'history',
      type: 'timeline',
      label: 'Release history',
      items: [
        { id: 'prepared', label: 'Package prepared', at: '09:00 UTC' },
        { id: 'queued', label: 'Handover queued', at: '09:15 UTC' },
      ],
    },
  ],
};

export const bookingForm: WidgetSpec = {
  title: 'Choose a pickup',
  summary: 'Select a pickup window and date locally. Nothing is booked.',
  state: [
    { key: 'pickup', type: 'date', min: '2024-02-27', max: '2024-03-03', initial: '2024-02-28' },
    {
      key: 'window',
      type: 'choice',
      initial: 9,
      options: [
        { label: 'Morning', value: 9 },
        { label: 'Afternoon', value: 14 },
      ],
    },
    { key: 'reminder', type: 'boolean', initial: false },
  ],
  nodes: [
    {
      id: 'window_input',
      type: 'choice',
      appearance: 'select',
      label: 'Pickup window',
      key: 'window',
    },
    { id: 'pickup_date', type: 'date_input', label: 'Pickup date', key: 'pickup' },
    {
      id: 'reminder_input',
      type: 'toggle',
      appearance: 'checkbox',
      label: 'Show pickup reminder',
      key: 'reminder',
    },
    { id: 'pickup_summary', type: 'metric', label: 'Selected date', value: [read('pickup')] },
    { id: 'pickup_time', type: 'metric', label: 'Hour', value: [read('window')] },
    {
      id: 'reminder_text',
      type: 'text',
      when: [read('reminder')],
      text: 'Bring the order confirmation.',
    },
    { id: 'booking_reset', type: 'reset', label: 'Reset pickup' },
  ],
};

export const draftForm: WidgetSpec = {
  title: 'Draft a short brief',
  summary: 'Preview local feedback as you enter a title and a note.',
  state: [
    { key: 'title', type: 'text', initial: '', maxLength: 40 },
    { key: 'note', type: 'text', initial: '', maxLength: 160, multiline: true },
  ],
  nodes: [
    { id: 'title_input', type: 'text_input', label: 'Brief title', key: 'title' },
    { id: 'note_input', type: 'text_input', label: 'Brief note', key: 'note' },
    {
      id: 'brief_preview',
      type: 'key_value',
      label: 'Brief preview',
      items: [{ label: 'Note', value: [read('note')] }],
    },
    {
      id: 'note_length',
      type: 'metric',
      label: 'Note length',
      value: [read('note'), { type: 'op', op: 'length' }],
    },
    {
      id: 'title_hint',
      type: 'text',
      when: [read('title'), literal(''), { type: 'op', op: 'eq' }],
      text: 'Add a title to identify your brief.',
    },
    { id: 'brief_reset', type: 'reset', label: 'Reset brief' },
  ],
};

export const releaseGuide: WidgetSpec = {
  title: 'Release guide',
  summary: 'A short release checklist and a note on reversing a change.',
  state: [{ key: 'show_recovery', type: 'boolean', initial: false }],
  nodes: [
    { id: 'release_title', type: 'text', appearance: 'heading', text: 'Before publishing' },
    {
      id: 'intro',
      type: 'rich_text',
      spans: [
        { text: 'Verify the candidate', emphasis: 'strong' },
        { text: ' before updating ' },
        { text: 'production', emphasis: 'code' },
        { text: '. Look for ' },
        { text: '<ready>', emphasis: 'code' },
        { text: ' in the output.' },
      ],
    },
    {
      id: 'steps',
      type: 'list',
      ordered: true,
      items: ['Review the release notes.', 'Run the smoke tests.'],
    },
    { id: 'break', type: 'divider' },
    { id: 'recovery_toggle', type: 'toggle', key: 'show_recovery', label: 'Show recovery note' },
    {
      id: 'recovery',
      type: 'group',
      when: [read('show_recovery')],
    },
    {
      id: 'recovery_quote',
      parent: 'recovery',
      type: 'text',
      appearance: 'quote',
      text: 'If validation fails, restore the previous release.',
    },
    {
      id: 'recovery_caption',
      parent: 'recovery',
      type: 'text',
      appearance: 'caption',
      text: 'Example recovery note.',
    },
  ],
};

export const activityCharts: WidgetSpec = {
  title: 'Activity breakdown',
  summary: 'Adjust Monday requests to compare proportions and daily activity.',
  state: [{ key: 'requests', type: 'number', min: 0, max: 8, initial: 2 }],
  nodes: [
    { id: 'requests_input', type: 'slider', label: 'Monday API requests', key: 'requests' },
    {
      id: 'request_share',
      type: 'chart',
      style: 'pie',
      label: 'Monday request share',
      points: [
        { label: 'API', value: [read('requests')] },
        { label: 'Worker', value: [literal(2)] },
      ],
    },
    {
      id: 'daily_activity',
      type: 'chart',
      style: 'heatmap',
      label: 'Daily request volume',
      points: [
        { row: 'API', label: 'Monday', value: [read('requests')] },
        { row: 'API', label: 'Tuesday', value: [literal(4)] },
        { row: 'Worker', label: 'Monday', value: [literal(2)] },
      ],
    },
  ],
};

export const planComparison: WidgetSpec = {
  title: 'Plans by seat count',
  summary: 'Compare the monthly price of each plan for the selected number of seats.',
  state: [
    { key: 'seats', type: 'number', initial: 2, min: 1, max: 10 },
    { key: 'include_current', type: 'boolean', initial: true },
    { key: 'include_archived', type: 'boolean', initial: false },
  ],
  nodes: [
    { id: 'seats_input', type: 'slider', label: 'Seat count', key: 'seats' },
    { id: 'current_input', type: 'toggle', label: 'Show current plans', key: 'include_current' },
    { id: 'archived_input', type: 'toggle', label: 'Show archived plans', key: 'include_archived' },
    {
      id: 'plans',
      type: 'repeat',
      label: 'Plans',
      keys: ['unit_price', 'available'],
      rows: [
        { id: 'basic', label: 'Basic plan', values: [9, true] },
        { id: 'team', label: 'Team plan', values: [15, true] },
        { id: 'legacy', label: 'Legacy plan', values: [6, false] },
      ],
      where: [
        read('available'),
        read('include_current'),
        { type: 'op', op: 'and' },
        read('available'),
        { type: 'op', op: 'not' },
        read('include_archived'),
        { type: 'op', op: 'and' },
        { type: 'op', op: 'or' },
      ],
    },
    { id: 'plan_details', type: 'group', parent: 'plans', layout: 'columns' },
    {
      id: 'monthly_price',
      type: 'metric',
      parent: 'plan_details',
      label: 'Monthly price',
      value: [read('unit_price'), read('seats'), { type: 'op', op: '*' }],
      suffix: 'USD',
    },
    {
      id: 'archived_note',
      type: 'text',
      parent: 'plan_details',
      when: [read('available'), { type: 'op', op: 'not' }],
      text: 'Archived plan.',
    },
  ],
};

const waiting = expression(read('running'), { type: 'op', op: 'not' });

export const simulator: WidgetSpec = {
  title: 'Job simulator',
  summary: 'Start and stop the job. A transition is valid only from the corresponding state.',
  state: [{ key: 'running', type: 'boolean', initial: false }],
  nodes: [
    { id: 'idle', type: 'text', text: 'Idle', when: waiting },
    { id: 'active', type: 'text', text: 'Running', when: [read('running')] },
    {
      id: 'start',
      type: 'button',
      label: 'Start job',
      enabled: waiting,
      set: [{ key: 'running', value: [literal(true)] }],
    },
    {
      id: 'stop',
      type: 'button',
      label: 'Stop job',
      enabled: [read('running')],
      set: [{ key: 'running', value: [literal(false)] }],
    },
    { id: 'events', type: 'log', label: 'Event log' },
  ],
};

const unanswered = expression(read('answered'), { type: 'op', op: 'not' });

export const quiz: WidgetSpec = {
  title: 'Quick quiz',
  summary: 'Which of these numbers is prime?',
  state: [
    { key: 'answered', type: 'boolean', initial: false },
    { key: 'score', type: 'number', min: 0, max: 1, initial: 0 },
  ],
  nodes: [
    {
      id: 'choice_a',
      type: 'button',
      label: '9',
      enabled: unanswered,
      set: [{ key: 'answered', value: [literal(true)] }],
    },
    {
      id: 'choice_b',
      type: 'button',
      label: '7',
      enabled: unanswered,
      set: [
        { key: 'answered', value: [literal(true)] },
        { key: 'score', value: [literal(1)] },
      ],
    },
    {
      id: 'feedback',
      type: 'text',
      text: '7 has no divisors other than 1 and itself.',
      when: [read('answered')],
    },
    { id: 'score', type: 'metric', label: 'Score', value: [read('score')], suffix: '/ 1' },
    { id: 'reset', type: 'reset', label: 'Try again' },
  ],
};

export const checklist: WidgetSpec = {
  title: 'Release checklist',
  summary: 'Check off finished tasks to update progress.',
  state: [
    { key: 'tested', type: 'boolean', initial: false },
    { key: 'documented', type: 'boolean', initial: false },
  ],
  derived: [
    {
      key: 'done',
      value: [
        read('tested'),
        { type: 'op', op: 'number' },
        read('documented'),
        { type: 'op', op: 'number' },
        { type: 'op', op: '+' },
      ],
    },
  ],
  nodes: [
    { id: 'test', type: 'toggle', label: 'Run tests', key: 'tested' },
    { id: 'docs', type: 'toggle', label: 'Update docs', key: 'documented' },
    { id: 'progress', type: 'metric', label: 'Progress', value: [read('done')], suffix: '/ 2' },
    { id: 'completion', type: 'progress', label: 'Completion', value: [read('done')], max: 2 },
    {
      id: 'chart',
      type: 'chart',
      label: 'Tasks',
      style: 'area',
      points: [
        { label: 'Done', value: [read('done')] },
        { label: 'Goal', value: [literal(2)] },
      ],
    },
    {
      id: 'line',
      type: 'chart',
      label: 'Trend',
      style: 'line',
      points: [
        { label: 'Start', value: [literal(0)] },
        { label: 'Now', value: [read('done')] },
      ],
    },
  ],
};

export const architecture = {
  title: 'Search architecture',
  kind: 'architecture',
  nodes: [
    { id: 'client', label: 'Client' },
    { id: 'api', label: 'API' },
    { id: 'store', label: 'Store' },
  ],
  edges: [
    { from: 'client', to: 'api' },
    { from: 'api', to: 'store' },
  ],
} satisfies UiDiagram;

export const sequence = {
  ...architecture,
  title: 'Search request',
  kind: 'sequence',
  edges: [
    { from: 'client', to: 'api', label: 'Query' },
    { from: 'api', to: 'store', label: 'Lookup' },
    { from: 'store', to: 'api', label: 'Matches' },
    { from: 'api', to: 'client', label: 'Results' },
  ],
} satisfies UiDiagram;
