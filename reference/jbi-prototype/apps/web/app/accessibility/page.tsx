import { Policy, UL } from '@/components/Page';
export const metadata = { title: 'Accessibility' };
export default function Page() {
  return <Policy eyebrow="Website" title="Accessibility" lead="Our commitment to an accessible reading and submission experience." sections={[
    ['Standards we follow', <UL items={['Readable typography and sufficient colour contrast in light and dark modes', 'Meaningful link text', 'Alternative text for informative images', 'Keyboard-accessible navigation with visible focus', 'Accessible article files where possible']} />],
    ['Report a barrier', <p>If any part of the site is difficult to use, tell us through the contact page and we will respond.</p>],
  ]} />;
}
