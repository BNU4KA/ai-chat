import { Component, startTransition, type ComponentRef, type ReactElement, type RefObject } from 'react';
import { Platform, type ScrollView } from 'react-native';

interface Props {
  children: ReactElement[];
  scroll: RefObject<ComponentRef<typeof ScrollView> | null>;
  highlighted: boolean;
  initialRows: number;
}

interface ScrollAnchor {
  node: HTMLElement;
  anchor: HTMLElement;
  top: number;
}

const BATCH_SIZE = 3;
const BATCH_DELAY = 16;

// Two full turns of long text already extend well beyond a phone viewport.
// Keep more short turns in the first paint to avoid filling a blank screen later.
export function initialHistoryRows(rows: readonly { content: string }[], width: number) {
  if (width > 600 || rows.length <= 8) return 8;
  let characters = 0;
  for (let i = rows.length - 4; i < rows.length; i++) {
    characters += Math.min(rows[i]!.content.length, 600);
  }
  return characters >= 1024 ? 4 : 8;
}

interface State {
  hidden: number;
  first: ReactElement['key'];
}

// Keep the newest rows interactive while earlier Markdown and controls mount.
// Deep links need their target in the first layout. Native uses server pagination.
export class MessageHistory extends Component<Props, State> {
  state: State = { hidden: 0, first: null };
  static getDerivedStateFromProps({ children, highlighted, initialRows }: Props, previous: State): State | null {
    const first = children[0]?.key ?? null;
    if (Platform.OS !== 'web' || highlighted) return { first, hidden: 0 };
    if (first === previous.first) return null;
    const added = previous.first === null ? -1 : children.findIndex((row) => row.key === previous.first);
    // Reveal the nearest batch in the same commit that removes the paging
    // button. Otherwise scrollTop can clamp at zero before we offset the row.
    const hidden = added > 0 ? previous.hidden + added - BATCH_SIZE : children.length - initialRows;
    return { first, hidden: Math.max(0, hidden) };
  }
  private timer?: ReturnType<typeof setTimeout>;

  private schedule(delay: number) {
    if (!this.state.hidden || this.timer) return;
    this.timer = setTimeout(() => {
      startTransition(() => this.setState(
        ({ hidden }) => ({ hidden: Math.max(0, hidden - BATCH_SIZE) }),
        () => {
          this.timer = undefined;
          this.schedule(BATCH_DELAY);
        },
      ));
    }, delay);
  }

  componentDidMount() {
    this.schedule(220);
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  // Read the same row on either side of React's commit. Its offset within
  // the content is independent of momentum scrolling and changes at the tail.
  getSnapshotBeforeUpdate(_: Props, previous: State) {
    if (Platform.OS !== 'web' ||
        (previous.hidden === this.state.hidden && previous.first === this.state.first)) return null;
    const node = this.props.scroll.current as unknown as HTMLElement | null;
    const anchor = node?.querySelector<HTMLElement>('[data-testid="chat-message"]');
    return node && anchor ? { node, anchor, top: anchor.offsetTop } : null;
  }

  componentDidUpdate(_: Props, _previous: State, snapshot: ScrollAnchor | null) {
    if (snapshot?.anchor.isConnected) {
      snapshot.node.scrollTop += snapshot.anchor.offsetTop - snapshot.top;
    }
    this.schedule(BATCH_DELAY);
  }

  render() {
    const { children, highlighted } = this.props;
    if (highlighted || !this.state.hidden) return children;
    // A branch change can shorten the conversation before the batches finish.
    return children.slice(Math.min(this.state.hidden, Math.max(0, children.length - this.props.initialRows)));
  }
}
