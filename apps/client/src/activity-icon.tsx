import type { ToolName } from '@ai-chat/contracts';
import Svg, { Path } from 'react-native-svg';

const page =
  'M14 2H7a3 3 0 0 0-3 3v14a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V8l-6-6Zm0 0v4a2 2 0 0 0 2 2h4';
const calendar =
  'M3 10h18M8 3v4m8-4v4M3 17V8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z';
const mail = 'M3 6l7 6a3 3 0 0 0 4 0l7-6';
const lens = 'M20 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm-1 3 3 3';
const pencil = 'M11 22l1-4 7-7a2.12 2.12 0 0 1 3 3l-7 7-4 1Zm6-9 3 3';
const photo =
  'M8 20H6a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4h8M3 18l5-5q1.5-1.5 3 0l1 1M9 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Z';
const paths = {
  brain:
    'M12 5a3 3 0 0 0-5.9-.7A4 4 0 0 0 3.5 10a4.5 4.5 0 0 0 .7 7.6A4 4 0 0 0 12 18V5a3 3 0 0 1 5.9-.7 4 4 0 0 1 2.6 5.7 4.5 4.5 0 0 1-.7 7.6A4 4 0 0 1 12 18M6.1 4.3Q6 6.6 8 7M17.9 4.3Q18 6.6 16 7M3.5 10Q5 9 6.5 10M20.5 10Q19 9 17.5 10M4.2 17.6Q4 15 7 15M19.8 17.6Q20 15 17 15M12 9Q12 12 9.5 12.5M12 9Q12 12 14.5 12.5',
  ask_user:
    'M21.5 11.5c0 5-4 9-9.5 9q-2.1 0-4-.8L3 21l1.2-4.4a9 9 0 0 1-1.7-5.1c0-5 4-9 9.5-9s9.5 4 9.5 9ZM9.4 9a2.7 2.7 0 1 1 4.1 2.4Q12 12 12 13m0 3v.1',
  search_web: 'M9 21a9.5 9.5 0 1 1 12-11M2 11h8M11.5 2Q5 10 10 20M12 2q3 3 3.5 7' + lens,
  read_web_page:
    'M2 8h20M6 5.5h.1M6 12h12M6 16h7M6 3h12a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z',
  list_files:
    'M8 2h7l5 5v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V4q0-2 1-2ZM3 7v11a4 4 0 0 0 4 4h8M11 10h5m-5 4h3',
  read_file: page + 'M8 12h8m-8 4h6',
  search_files: 'M9 22H7a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3h7l6 6v2M14 2v4a2 2 0 0 0 2 2h4' + lens,
  list_project_documents:
    'M2 10h20M2 17V7a3 3 0 0 1 3-3h4q1 0 2 1l2 2h6a3 3 0 0 1 3 3v7a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4Z',
  read_project_document: 'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15M5.5 9l3 .5m7 0 3-.5',
  search_mail: 'M9 19H6a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v2M3 6l8 6 9-6' + lens,
  read_mail: 'M6 5h12a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4Z' + mail,
  create_mail_draft: 'M8 19H6a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4h12q3 0 3 2' + mail + pencil,
  send_mail: 'M3 10 20 3q2-1 1 1l-7 17q-.6 1.4-1.3 0L10 14l-7-2.7q-1.4-.7 0-1.3ZM10 14 20 4',
  list_calendar_events: calendar + 'M7 14h.1M12 14h.1M17 14h.1M7 17.5h.1M12 17.5h.1',
  get_calendar_availability: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
  create_calendar_event: calendar + 'M9 15.5h6M12 12.5v6',
  update_calendar_event: calendar + 'M8 15.5h8m-2.5-2.5 2.5 2.5-2.5 2.5',
  switch_model: 'M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5M21 14a9 9 0 0 1-15 5l-3-3m0 5v-5h5',
  generate_image:
    photo + 'M8 20h9a4 4 0 0 0 4-4v-3M18 2q.5 4 4 4.5-3.5.5-4 4.5-.5-4-4-4.5Q17.5 6 18 2Z',
  edit_image: photo + 'M14 3q6 0 6 5' + pencil,
  create_document: page + 'M9 14h6m-3-3v6',
  draft_document: 'M9 22H7a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v2M8 7h7m-7 4h5' + pencil,
  edit_document: 'M9 22H7a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3h7l6 6h-4a2 2 0 0 1-2-2V2' + pencil,
  check: 'M4 12.5 9 18 20 6',
  close: 'M6 6l12 12M18 6 6 18',
} satisfies Record<ToolName | 'check' | 'close' | 'brain', string>;

export function ActivityIcon({
  name,
  color,
  size = 18,
}: {
  name: keyof typeof paths;
  color: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <Path
        d={paths[name]}
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}
