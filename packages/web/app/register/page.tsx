import { redirect } from 'next/navigation';

/** Self-registration is closed: new workers join through an invitation link (/join/<code>). */
export default function RegisterPage() {
  redirect('/login');
}
