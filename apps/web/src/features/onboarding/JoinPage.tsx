import { Navigate, useParams } from 'react-router-dom';
import { pendingInvite } from '../../lib/auth';

/** /join/:code — ссылка-приглашение в группу. Код запоминаем и применяем после входа на онбординге (AC-4). */
export function JoinPage() {
  const { code } = useParams();
  if (code) pendingInvite.set(code); // идемпотентно
  return <Navigate to="/onboarding" replace />;
}
