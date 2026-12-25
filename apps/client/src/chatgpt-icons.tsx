import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type ChatGptIconName =
  | 'progress'
  | 'summary'
  | 'sidebar'
  | 'sidebarHidden'
  | 'newChat'
  | 'search'
  | 'library'
  | 'scheduled'
  | 'projects'
  | 'bell'
  | 'plus'
  | 'arrowUp'
  | 'arrowDown'
  | 'stop'
  | 'copy'
  | 'check'
  | 'retry'
  | 'share'
  | 'edit'
  | 'trash'
  | 'dots'
  | 'chevronDown'
  | 'chevronRight'
  | 'globe'
  | 'camera'
  | 'photo'
  | 'paperclip'
  | 'settings'
  | 'sliders'
  | 'pin'
  | 'close';

export function ChatGptIcon({
  name,
  size = 18,
  color,
}: {
  name: ChatGptIconName;
  size?: number;
  color: string;
}) {
  if (name === 'progress' || name === 'summary') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden={true}>
        <Path
          d={name === 'progress' ? 'M5 19v-5m7 5V9m7 10V4' : 'M4 5h16M4 12h16M4 19h9'}
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
        />
      </Svg>
    );
  }
  if (name === 'sidebar') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M11.5 2.308a3.026 3.026 0 0 1 3.025 3.025v5.333a3.026 3.026 0 0 1-3.025 3.025h-7a3.026 3.026 0 0 1-3.025-3.025V5.333A3.026 3.026 0 0 1 4.5 2.308zM6.525 12.642H11.5c1.09 0 1.975-.885 1.975-1.976V5.333c0-1.09-.884-1.975-1.975-1.975H6.525zM4.5 3.358c-1.09 0-1.975.884-1.975 1.975v5.333c0 1.09.884 1.976 1.975 1.976h.975V3.358z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'sidebarHidden') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M4.667 4.809c.29 0 .525.235.525.525v5.333a.526.526 0 0 1-1.05 0V5.334c0-.29.235-.525.525-.525"
          fill={color}
        />
        <Path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M11.5 2.308a3.026 3.026 0 0 1 3.025 3.025v5.333a3.026 3.026 0 0 1-3.025 3.025h-7a3.026 3.026 0 0 1-3.025-3.025V5.333A3.026 3.026 0 0 1 4.5 2.308zm-7 1.05c-1.09 0-1.975.884-1.975 1.975v5.333c0 1.09.884 1.976 1.975 1.976h7c1.09 0 1.975-.885 1.975-1.976V5.333c0-1.09-.884-1.975-1.975-1.975z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'newChat') {
    return (
      <Svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
        <Path
          d="M8.167 2.501a.665.665 0 0 1 0 1.33H5.834a2 2 0 0 0-2.002 2.002v8.333c0 1.106.896 2.002 2.002 2.002h8.333a2 2 0 0 0 2.002-2.002v-2.333a.665.665 0 0 1 1.33 0v2.333a3.33 3.33 0 0 1-3.332 3.332H5.834a3.33 3.33 0 0 1-3.332-3.332V5.833a3.333 3.333 0 0 1 3.332-3.332z"
          fill={color}
        />
        <Path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M13.427 3.104a2.451 2.451 0 0 1 3.46 3.472l-5.163 5.203a3.13 3.13 0 0 1-1.55.853l-2.386.524a.815.815 0 0 1-.97-.971l.525-2.38c.13-.59.429-1.131.86-1.556zm2.512.953a1.12 1.12 0 0 0-1.579-.006L9.136 9.196c-.247.245-.42.555-.495.895l-.351 1.594 1.598-.352c.338-.074.648-.245.892-.491l5.162-5.203a1.12 1.12 0 0 0-.003-1.582"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'search') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M7.328 1.91a5.359 5.359 0 0 1 4.116 8.788l2.6 2.6a.525.525 0 0 1-.743.742l-2.605-2.605A5.359 5.359 0 1 1 7.329 1.91m0 1.05a4.308 4.308 0 1 0 0 8.616 4.308 4.308 0 0 0 0-8.615"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'library') {
    return (
      <Svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
        <Path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M14.402 2.648a2.15 2.15 0 0 1 2.547 1.783l1.782 10.11a2.15 2.15 0 0 1-1.782 2.547l-1.494.263a2.15 2.15 0 0 1-2.547-1.782l-.857-4.86v4.424a2.2 2.2 0 0 1-2.198 2.198H8.337c-.597 0-1.137-.24-1.534-.626a2.2 2.2 0 0 1-1.533.626H3.754a2.2 2.2 0 0 1-2.198-2.198V5.134a2.2 2.2 0 0 1 2.198-2.198H5.27c.597 0 1.137.24 1.533.626a2.2 2.2 0 0 1 1.534-.626h1.516a2.2 2.2 0 0 1 2.198 2.198v.77l.85-4.782a2.15 2.15 0 0 1 1.5-1.474zm-4.55 1.618h-1.516a.87.87 0 0 0-.868.868v10c0 .48.389.868.868.868h1.517a.87.87 0 0 0 .868-.868v-10a.87.87 0 0 0-.868-.868zm-4.582 0H3.754a.87.87 0 0 0-.868.868v10c0 .48.389.868.868.868H5.27a.87.87 0 0 0 .868-.868v-10a.87.87 0 0 0-.868-.868zm9.362-.308-1.494.263a.82.82 0 0 0-.68.973l1.782 10.11a.82.82 0 0 0 .973.68l1.494-.263a.82.82 0 0 0 .68-.973l-1.782-10.11a.82.82 0 0 0-.973-.68z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'scheduled') {
    return (
      <Svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
        <Circle cx={10} cy={10} r={7.5} stroke={color} strokeWidth={1.33} />
        <Path
          d="M10 5.834v3.994c0 .11-.044.216-.122.294l-1.961 1.961"
          stroke={color}
          strokeWidth={1.33}
          strokeLinecap="round"
        />
      </Svg>
    );
  }
  if (name === 'projects') {
    return (
      <Svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
        <Path
          d="M6.995 2.7c.454 0 .899.135 1.276.387l1.66 1.106c.17.114.37.174.574.174H15.3A2.834 2.834 0 0 1 18.134 7.2v7.134a2.967 2.967 0 0 1-2.967 2.967H4.833a2.967 2.967 0 0 1-2.967-2.967V5.667A2.967 2.967 0 0 1 4.833 2.7zm9.871 7.1H3.134v4.534c0 .939.76 1.7 1.699 1.7h10.334a1.7 1.7 0 0 0 1.7-1.7zM3.134 8.534h13.732V7.2c0-.865-.701-1.566-1.566-1.566h-4.795c-.454 0-.899-.134-1.276-.386l-1.66-1.107a1.03 1.03 0 0 0-.574-.173H4.833a1.7 1.7 0 0 0-1.7 1.699z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'bell') {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        stroke={color}
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={true}
      >
        <Path d="M15 7a5 5 0 0 0-10 0c0 4.5-2 6-2 6h14s-2-1.5-2-6" />
        <Path d="M8.5 16a1.7 1.7 0 0 0 3 0" />
      </Svg>
    );
  }
  if (name === 'plus') {
    return (
      <Svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
        <Path
          d="M10 2.459c.483 0 .876.391.876.874v5.792h5.79a.875.875 0 1 1 0 1.75h-5.79v5.791a.875.875 0 0 1-1.75 0v-5.79H3.333a.875.875 0 0 1 0-1.75h5.791V3.333c0-.484.392-.876.876-.876"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'arrowUp') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M7.458 2.472a.86.86 0 0 1 1.083 0l.066.059 4.43 4.431a.525.525 0 1 1-.742.743l-3.77-3.771v9.4a.525.525 0 0 1-1.05 0V3.931l-3.77 3.773a.525.525 0 0 1-.743-.743l4.43-4.431z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'arrowDown') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M8 2.142c.29 0 .526.235.526.525v9.398l3.77-3.77a.525.525 0 0 1 .741.743l-4.43 4.43a.86.86 0 0 1-1.214 0l-4.43-4.43a.525.525 0 0 1 .741-.742l3.77 3.77V2.667c0-.29.236-.525.526-.525"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'stop') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M10.466 2.917a2.617 2.617 0 0 1 2.618 2.616v4.933a2.62 2.62 0 0 1-2.618 2.618H5.533a2.617 2.617 0 0 1-2.616-2.618V5.533a2.617 2.617 0 0 1 2.616-2.617z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'copy') {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={true}
      >
        <Rect x={8} y={8} width={12} height={13} rx={2.5} />
        <Path d="M16 8V5.5A2.5 2.5 0 0 0 13.5 3h-8A2.5 2.5 0 0 0 3 5.5v10A2.5 2.5 0 0 0 5.5 18H8" />
      </Svg>
    );
  }
  if (name === 'check') {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={true}
      >
        <Path d="M3 8.5 6.5 12 13 4.5" />
      </Svg>
    );
  }
  if (name === 'retry') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M8 1.641a6.35 6.35 0 0 1 5.308 2.86V3.138a.526.526 0 0 1 1.05 0v2.917c0 .29-.235.525-.525.525h-2.592a.524.524 0 1 1 0-1.05h1.457a5.308 5.308 0 1 0 .48 3.65.525.525 0 1 1 1.022.232A6.36 6.36 0 0 1 1.642 8 6.36 6.36 0 0 1 8 1.64"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'share') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M8 1.6a.525.525 0 0 1 .371.154l2.9 2.9a.525.525 0 1 1-.742.742L8.525 3.393v6.84a.525.525 0 0 1-1.05 0V3.393L5.471 5.396a.525.525 0 0 1-.742-.742l2.9-2.9A.525.525 0 0 1 8 1.6"
          fill={color}
        />
        <Path
          d="M2.667 8.142c.29 0 .525.235.525.525v2.534c0 .888.72 1.608 1.608 1.608h6.4c.888 0 1.608-.72 1.608-1.608V8.667a.525.525 0 1 1 1.05 0v2.534a2.66 2.66 0 0 1-2.658 2.658H4.8a2.66 2.66 0 0 1-2.659-2.658V8.667c0-.29.236-.525.526-.525"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'edit') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M9.415 2.545c1.142-1.029 2.873-.974 3.925.096 1.12 1.081 1.156 2.9.007 4.049l-5.591 5.59a4.16 4.16 0 0 1-2.064 1.185H5.69l-3.092.711-.001-.002c-.133.032-.4.059-.614-.154-.214-.214-.187-.483-.155-.615l.71-3.086a4.2 4.2 0 0 1 1.15-2.052l5.618-5.618zM4.43 9.01a3.14 3.14 0 0 0-.867 1.541l-.001.003-.567 2.452 2.461-.564a3.1 3.1 0 0 0 1.54-.884l.008-.01 4.521-4.522L8.97 4.469zm8.169-5.626c-.673-.693-1.82-.721-2.551.008l-.001-.001-.335.335 2.557 2.557.335-.335c.737-.737.703-1.88.007-2.551z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'trash') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M6.667 6.808c.29 0 .526.235.526.525v3.34a.525.525 0 0 1-1.051 0v-3.34c0-.29.235-.525.525-.525M9.333 6.808c.29 0 .526.235.526.525v3.34a.525.525 0 0 1-1.051 0v-3.34c0-.29.235-.525.525-.525"
          fill={color}
        />
        <Path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M8 1.254a3.19 3.19 0 0 1 3.177 2.888h2.49a.526.526 0 0 1 0 1.05h-.498l-.47 6.987a2.525 2.525 0 0 1-2.518 2.356H5.83a2.526 2.526 0 0 1-2.52-2.352l-.479-6.99h-.499a.526.526 0 0 1 0-1.051h2.49A3.193 3.193 0 0 1 8 1.254M4.36 12.11a1.476 1.476 0 0 0 1.471 1.374h4.35c.776 0 1.42-.601 1.472-1.376l.463-6.916H3.885zM8 2.305a2.14 2.14 0 0 0-2.117 1.837h4.234A2.14 2.14 0 0 0 8 2.305"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'dots') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M3.334 6.808a1.192 1.192 0 1 1-.002 2.385 1.192 1.192 0 0 1 .002-2.385M8 6.808a1.193 1.193 0 1 1-.002 2.385 1.193 1.193 0 0 1 .003-2.385M12.667 6.808a1.192 1.192 0 1 1-.002 2.385 1.192 1.192 0 0 1 .002-2.385"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'chevronDown') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M11.629 6.295a.525.525 0 1 1 .742.743l-3.765 3.764a.86.86 0 0 1-1.212 0L3.629 7.038a.525.525 0 1 1 .742-.743L8 9.925z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'chevronRight') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M5.962 11.629a.525.525 0 1 0 .743.742l3.764-3.765a.86.86 0 0 0 0-1.212L6.705 3.629a.525.525 0 1 0-.743.742L9.592 8z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'globe') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M8 1.475a6.526 6.526 0 1 1 0 13.05 6.526 6.526 0 0 1 0-13.05m-2.13 7.05c.056 1.386.327 2.611.724 3.504.223.503.475.878.73 1.12.25.238.479.326.676.326s.425-.088.676-.327c.254-.241.506-.616.73-1.119.396-.893.668-2.118.724-3.504zm-3.32 0a5.48 5.48 0 0 0 3.404 4.552 6 6 0 0 1-.32-.62c-.464-1.048-.759-2.424-.815-3.932zm8.63 0c-.056 1.508-.35 2.884-.815 3.931a6 6 0 0 1-.32.621 5.48 5.48 0 0 0 3.404-4.552zM5.954 2.922a5.48 5.48 0 0 0-3.403 4.553h2.268c.056-1.508.35-2.884.816-3.931q.146-.33.32-.622M8 2.525c-.197 0-.426.088-.677.327-.254.241-.506.616-.73 1.119-.396.893-.667 2.118-.723 3.504h4.26c-.056-1.386-.328-2.611-.725-3.504-.223-.503-.475-.878-.73-1.12-.25-.238-.478-.326-.675-.326m2.045.397q.174.292.32.622c.466 1.047.759 2.422.815 3.93h2.27a5.48 5.48 0 0 0-3.405-4.552"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'camera' || name === 'photo') {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={1.7}
        strokeLinejoin="round"
        aria-hidden={true}
      >
        {name === 'camera' ? (
          <>
            <Path d="M3 7h4l2-3h6l2 3h4a1 1 0 011 1v11a1 1 0 01-1 1H3a1 1 0 01-1-1V8a1 1 0 011-1Z" />
            <Circle cx={12} cy={13} r={4} />
          </>
        ) : (
          <>
            <Rect x={3} y={3} width={18} height={18} rx={3} />
            <Circle cx={8} cy={8} r={1.5} />
            <Path d="m3 17 5-5 3 3 5-6 5 6" />
          </>
        )}
      </Svg>
    );
  }
  if (name === 'paperclip') {
    return (
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
        <Path
          d="M6.142 10.166V4.5c0-1.798 1.393-3.192 3.191-3.192 1.816 0 3.22 1.408 3.22 3.223v5.627c0 2.577-1.983 4.534-4.554 4.534-2.563 0-4.524-1.963-4.524-4.526V5.833a.526.526 0 0 1 1.05 0v4.333c0 1.984 1.491 3.476 3.474 3.476 1.997 0 3.504-1.494 3.504-3.484V4.53c0-1.236-.936-2.172-2.17-2.172-1.218 0-2.142.923-2.142 2.141v5.666c0 .468.341.809.809.809s.809-.34.809-.809V5.833a.525.525 0 1 1 1.05 0v4.333c0 1.048-.811 1.859-1.859 1.859a1.83 1.83 0 0 1-1.858-1.859"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'settings') {
    return (
      <Svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
        <Path
          d="M10 6.587a3.417 3.417 0 1 1 0 6.834 3.417 3.417 0 0 1 0-6.834m0 1.33A2.087 2.087 0 1 0 10 12.09 2.087 2.087 0 0 0 10 7.917"
          fill={color}
        />
        <Path
          d="M10.746 1.49a1.7 1.7 0 0 1 1.474.85l.986 1.719a.37.37 0 0 0 .318.183h1.983a1.7 1.7 0 0 1 1.472.849l.736 1.276a1.7 1.7 0 0 1 .006 1.689L16.616 10l1.105 1.944a1.7 1.7 0 0 1-.006 1.688l-.736 1.276a1.7 1.7 0 0 1-1.472.85h-1.983a.37.37 0 0 0-.318.182l-.987 1.718a1.7 1.7 0 0 1-1.473.852H9.253a1.7 1.7 0 0 1-1.472-.853l-.988-1.717a.37.37 0 0 0-.317-.182H4.493a1.7 1.7 0 0 1-1.472-.85l-.736-1.275a1.7 1.7 0 0 1-.006-1.689L3.385 10 2.279 8.056a1.7 1.7 0 0 1 .006-1.689l.737-1.276a1.7 1.7 0 0 1 1.471-.85l1.983.001c.131 0 .253-.07.318-.183L7.78 2.34a1.7 1.7 0 0 1 1.473-.852zM9.254 2.82a.37.37 0 0 0-.32.184l-.988 1.719c-.303.526-.864.85-1.47.85H4.493a.37.37 0 0 0-.32.183l-.736 1.276a.37.37 0 0 0-.002.366L4.726 9.67c.043.075.07.159.082.244l.005.087a.7.7 0 0 1-.087.33l-1.29 2.272a.37.37 0 0 0 .001.366l.737 1.275a.37.37 0 0 0 .32.185h1.982c.606 0 1.167.323 1.47.85l.989 1.718a.37.37 0 0 0 .319.185h1.492a.37.37 0 0 0 .32-.185l.988-1.719c.303-.526.864-.85 1.47-.85h1.983a.37.37 0 0 0 .32-.184l.735-1.275a.37.37 0 0 0 .002-.367l-1.29-2.27a.67.67 0 0 1 0-.661l1.29-2.272a.37.37 0 0 0 0-.366l-.738-1.276a.37.37 0 0 0-.32-.184h-1.982a1.7 1.7 0 0 1-1.47-.85l-.988-1.718a.37.37 0 0 0-.319-.185z"
          fill={color}
        />
      </Svg>
    );
  }
  if (name === 'sliders') {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        stroke={color}
        strokeWidth={1.35}
        strokeLinecap="round"
        aria-hidden={true}
      >
        <Path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
        <Circle cx={5.5} cy={4.5} r={1.4} fill={color} stroke="none" />
        <Circle cx={10.5} cy={8} r={1.4} fill={color} stroke="none" />
        <Circle cx={6.5} cy={11.5} r={1.4} fill={color} stroke="none" />
      </Svg>
    );
  }
  if (name === 'pin') {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        stroke={color}
        strokeWidth={1.35}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={true}
      >
        <Path d="M9.8 2.2 13.8 6.2 12.1 7.9 10.6 7.4 7.7 10.3 8.2 12.2 6.8 13.6 4.6 11.4 2.1 13.9 4.6 11.4 2.4 9.2 3.8 7.8 5.7 8.3 8.6 5.4 8.1 3.9z" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
      <Path
        d="M11.879 3.379a.525.525 0 0 1 .742.742L8.74 8l3.88 3.879a.525.525 0 1 1-.742.742l-3.88-3.88-3.878 3.88a.525.525 0 1 1-.742-.742l3.879-3.88-3.88-3.878a.525.525 0 0 1 .743-.742L8 7.258z"
        fill={color}
      />
    </Svg>
  );
}
