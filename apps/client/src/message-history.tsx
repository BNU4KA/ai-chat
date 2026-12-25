import { Component, startTransition, type ComponentRef, type ReactElement, type RefObject } from 'react';
import { Platform, type ScrollView } from 'react-native';

interface Props {
  children: ReactElement[];
  scroll: RefObject<ComponentRef<typeof ScrollView> | null>;
  highlighted: boolean;
}

interface ScrollAnchor {
  node: HTMLElement;
  anchor: HTMLElement;
  top: number;
}

const INITIAL_ROWS = 8;
const BATCH_SIZE = 3;

interface State {
  hidden: number;
}

// Keep the newest rows interactive while earlier Markdown and controls mount.
// Deep links need their target in the first layout. Native uses server pagination.
export class MessageHistory extends Component<Props, State> {
  state = {
    hidden: Platform.OS === 'web' && !this.props.highlighted
      ? Math.max(0, this.props.children.length - INITIAL_ROWS) : 0,
  };
  private timer?: ReturnType<typeof setTimeout>;

  private schedule(delay: number) {
    if (!this.state.hidden || this.timer) return;
    this.timer = setTimeout(() => {
      startTransition(() => this.setState(
        ({ hidden }) => ({ hidden: Math.max(0, hidden - BATCH_SIZE) }),
        () => {
          this.timer = undefined;
          this.schedule(40);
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
    if (previous.hidden === this.state.hidden) return null;
    const node = this.props.scroll.current as unknown as HTMLElement | null;
    const anchor = node?.querySelector<HTMLElement>('[data-testid="chat-message"]');
    return node && anchor ? { node, anchor, top: anchor.offsetTop } : null;
  }

  componentDidUpdate(_: Props, _previous: State, snapshot: ScrollAnchor | null) {
    if (snapshot?.anchor.isConnected) {
      snapshot.node.scrollTop += snapshot.anchor.offsetTop - snapshot.top;
    }
  }

  render() {
    const { children, highlighted } = this.props;
    if (highlighted || !this.state.hidden) return children;
    // A branch change can shorten the conversation before the batches finish.
    return children.slice(Math.min(this.state.hidden, Math.max(0, children.length - INITIAL_ROWS)));
  }
}
