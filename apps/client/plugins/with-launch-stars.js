const { withAppDelegate, withDangerousMod, withMainActivity } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// Coordinates in the 160pt launch image. A quarter turn is a seamless loop.
const stars = [
  {
    name: 'large',
    x: 92.5,
    y: 68.5,
    radius: 45,
    direction: 1,
    times: [0, 0.13, 0.32, 0.54, 0.74, 1],
  },
  {
    name: 'small',
    x: 51.5,
    y: 110,
    radius: 27,
    direction: -1,
    times: [0, 0.24, 0.49, 0.7, 0.88, 1],
  },
];
const duration = 860;
const scales = [1, 1.12, 0.58, 1.17, 0.94, 1];
const angles = [0, -9, 45, 99, 87, 90];

function animatedLogo() {
  const groups = stars
    .map(
      ({ name, x, y, radius }) => `
    <group android:name="${name}" android:translateX="${x}" android:translateY="${y}">
      <group android:scaleX="${radius / 100}" android:scaleY="${radius / 100}">
        <path android:fillColor="#FFFFFF" android:pathData="M0,-100 C12,-30 30,-12 100,0 C30,12 12,30 0,100 C-12,30 -30,12 -100,0 C-30,-12 -12,-30 0,-100Z"/>
      </group>
    </group>`,
    )
    .join('');
  const targets = stars
    .map(({ name, times, direction }) => {
      const properties = {
        scaleX: scales,
        scaleY: scales,
        rotation: angles.map((a) => a * direction),
      };
      const holders = Object.entries(properties)
        .map(
          ([property, values]) => `
      <propertyValuesHolder android:propertyName="${property}" android:valueType="floatType">
        ${times.map((t, i) => `<keyframe android:fraction="${t}" android:value="${values[i].toFixed(2)}"/>`).join('\n        ')}
      </propertyValuesHolder>`,
        )
        .join('');
      return `
  <target android:name="${name}">
    <aapt:attr name="android:animation">
      <objectAnimator android:duration="${duration}" android:repeatCount="-1" android:interpolator="@android:interpolator/linear">${holders}
      </objectAnimator>
    </aapt:attr>
  </target>`;
    })
    .join('');
  // Android's 288dp splash canvas includes a 64dp inset around the logo.
  return `<animated-vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt">
  <aapt:attr name="android:drawable">
    <vector android:width="288dp" android:height="288dp" android:viewportWidth="288" android:viewportHeight="288">
      <group android:translateX="64" android:translateY="64">${groups}
      </group>
    </vector>
  </aapt:attr>${targets}
</animated-vector>\n`;
}

const marker = '// ai-chat-launch-stars';
function customizeRoot() {
  return `
  ${marker}
  override func customize(_ rootView: UIView) {
    super.customize(rootView)
    guard !UIAccessibility.isReduceMotionEnabled,
          let host = rootView as? RCTSurfaceHostingProxyRootView,
          let logo = (host.loadingView as UIView?)?.subviews.compactMap({ $0 as? UIImageView }).first else { return }

    // Animate the existing Expo loading view so its lifecycle and fade stay intact.
    NSLayoutConstraint.activate([logo.widthAnchor.constraint(equalToConstant: 160),
                                 logo.heightAnchor.constraint(equalToConstant: 160)])
    logo.image = nil
    func sparkle(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat, _ direction: Double, _ times: [NSNumber]) {
      let star = CAShapeLayer()
      star.position = CGPoint(x: x, y: y)
      star.fillColor = UIColor.white.cgColor
      let curve = UIBezierPath()
      curve.move(to: CGPoint(x: 0, y: -radius))
      for i in 0..<4 {
        let turn = CGAffineTransform(rotationAngle: CGFloat(i) * .pi / 2)
        curve.addCurve(to: CGPoint(x: radius, y: 0).applying(turn),
          controlPoint1: CGPoint(x: 0.12 * radius, y: -0.3 * radius).applying(turn),
          controlPoint2: CGPoint(x: 0.3 * radius, y: -0.12 * radius).applying(turn))
      }
      star.path = curve.cgPath
      logo.layer.addSublayer(star)
      let spin = CAKeyframeAnimation(keyPath: "transform.rotation.z")
      spin.values = [${angles.join(', ')}].map { Double($0) * direction * .pi / 180 }
      let pulse = CAKeyframeAnimation(keyPath: "transform.scale")
      pulse.values = [${scales.join(', ')}]
      for animation in [spin, pulse] {
        animation.keyTimes = times
        animation.duration = ${duration / 1000}
        animation.repeatCount = .infinity
        star.add(animation, forKey: animation.keyPath)
      }
    }
    ${stars.map((s) => `sparkle(${s.x}, ${s.y}, ${s.radius}, ${s.direction}, [${s.times.join(', ')}])`).join('\n    ')}
  }
`;
}

module.exports = function withLaunchStars(config) {
  config = withAppDelegate(config, (mod) => {
    const delegate = mod.modResults;
    if (delegate.contents.includes(marker)) return mod;
    const hook = /class ReactNativeDelegate: ExpoReactNativeFactoryDelegate\s*\{/;
    if (!hook.test(delegate.contents)) throw new Error('Missing Expo ReactNativeDelegate');
    delegate.contents = delegate.contents.replace(hook, (match) => match + customizeRoot());
    return mod;
  });
  config = withMainActivity(config, async (mod) => {
    const activity = mod.modResults;
    if (activity.contents.includes('// ai-chat-launch-overlay')) return mod;
    const hook = /super\.onCreate\((?:null|savedInstanceState)\)/;
    if (!hook.test(activity.contents)) throw new Error('Missing MainActivity.onCreate');
    const overlay = await fs.readFile(path.join(__dirname, 'launch-overlay.kt'), 'utf8');
    activity.contents = activity.contents.replace(hook, (match) => match + '\n' + overlay);
    return mod;
  });
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const dir = path.join(
        mod.modRequest.platformProjectRoot,
        'app/src/main/res/drawable-anydpi-v31',
      );
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, 'splashscreen_logo.xml'), animatedLogo());
      return mod;
    },
  ]);
};
