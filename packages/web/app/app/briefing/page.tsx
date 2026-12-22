import { redirect } from 'next/navigation';

/** The briefing now lives on the site page of each shift; old links and home-screen shortcuts land on the shifts. */
export default function BriefingPage() {
  redirect('/app/checkin');
}
