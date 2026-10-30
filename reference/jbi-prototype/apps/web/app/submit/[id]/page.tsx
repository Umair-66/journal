import { Wizard } from '@/components/Wizard';
export const metadata = { title: 'Submit a manuscript' };
export default function Page({ params }: { params: { id: string } }) { return <Wizard draftId={params.id} />; }
