// Привязка Telegram-группы к группе приложения (фича chat-report). Права проверяет БД: RPC отвечают forbidden
// ученику, чужим и постороннему (CR-21…23); здесь — только вызовы и кеш статуса.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import type { ChatStatus, LinkCode } from '../group-chat';

export const GROUP_CHAT_KEY = 'group_chat';

/**
 * Статус привязки. Пока есть действующий код (устаз выбирает чат в Telegram) — опрос раз в 5 с, чтобы карточка
 * сама показала «привязана»; при возврате из Telegram — refetchOnWindowFocus. Без кода опроса нет.
 */
export function useGroupChat(gymId: string | undefined) {
  return useQuery({
    queryKey: [GROUP_CHAT_KEY, gymId],
    enabled: Boolean(gymId),
    refetchOnWindowFocus: true,
    refetchInterval: (q) => {
      const s = q.state.data as ChatStatus | undefined;
      return s?.pending_code && s.pending_code.expires_at > Date.now() ? 5_000 : false;
    },
    queryFn: async (): Promise<ChatStatus> => {
      const { data, error } = await supabase.rpc('group_chat_status', { p_gym: gymId });
      if (error) throw error;
      return data as ChatStatus;
    },
  });
}

/** «Привязать Telegram-группу»: новый одноразовый код; прежний гаснет (CR-2). */
export function useChatLinkCode(gymId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<LinkCode> => {
      const { data, error } = await supabase.rpc('chat_link_code', { p_gym: gymId });
      if (error) throw error;
      return data as LinkCode;
    },
    onSuccess: (code) => {
      // Код сразу в карточке, не дожидаясь перечитывания статуса
      qc.setQueryData<ChatStatus>([GROUP_CHAT_KEY, gymId], (s) =>
        s ? { ...s, pending_code: { code: code.code, expires_at: code.expires_at } } : s,
      );
      return qc.invalidateQueries({ queryKey: [GROUP_CHAT_KEY, gymId] });
    },
  });
}

/** «Ежедневный отчёт» вкл/выкл (CR-7). */
export function useSetChatReport(gymId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean): Promise<ChatStatus> => {
      const { data, error } = await supabase.rpc('set_chat_report', { p_gym: gymId, p_enabled: enabled });
      if (error) throw error;
      return data as ChatStatus;
    },
    onSuccess: (s) => qc.setQueryData([GROUP_CHAT_KEY, gymId], s),
  });
}

/** «Отвязать» (CR-6). */
export function useUnlinkChat(gymId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<ChatStatus> => {
      const { data, error } = await supabase.rpc('unlink_group_chat', { p_gym: gymId });
      if (error) throw error;
      return data as ChatStatus;
    },
    onSuccess: (s) => qc.setQueryData([GROUP_CHAT_KEY, gymId], s),
  });
}
