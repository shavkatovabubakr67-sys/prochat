import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Users,
  Archive,
  Bell,
  Search,
  ShieldCheck,
  Settings,
  Sun,
  Moon,
  Plus,
  Phone,
  Video,
  Info,
  ArrowLeft,
  Pin,
  Sparkles,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  Link2,
  Radio,
  UserPlus,
} from 'lucide-react';
import { api, ApiError } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useCall } from '../context/CallContext';
import { Avatar } from '../components/common/Avatar';
import { ModalDialog } from '../components/common/ModalDialog';
import { MessageBubble } from '../components/chat/MessageBubble';
import { MessageInput } from '../components/chat/MessageInput';
import { ForwardModal } from '../components/chat/ForwardModal';
import { CreateGroupModal } from '../components/groups/CreateGroupModal';
import { RightInfoDrawer } from '../components/groups/RightInfoDrawer';
import { ContactsPanel } from '../components/contacts/ContactsPanel';
import { SettingsModal } from '../components/profile/SettingsModal';
import { OwnerAdminModal } from '../components/owner/OwnerAdminModal';
import { GlobalSearchModal } from '../components/search/GlobalSearchModal';
import { NotificationsModal } from '../components/notifications/NotificationsModal';
import { CallOverlay } from '../components/calls/CallOverlay';
import { GroupVoicePanel } from '../components/calls/GroupVoicePanel';
import { formatLastSeen, formatTime, formatDuration } from '../utils/format';
import { playMessageSound } from '../utils/sounds';
import type {
  AttachmentItem,
  ChatMessage,
  ConversationItem,
  NotificationItem,
  PublicUser,
} from '../types';

type LeftTab = 'chats' | 'contacts' | 'archived' | 'calls';

export function WorkspacePage() {
  const { user } = useAuth();
  const { socket, connected } = useSocket();
  const { resolvedTheme, toggleQuickTheme } = useTheme();
  const { showToast } = useToast();
  const { startCall, voiceParticipantsByGroup } = useCall();

  const [leftTab, setLeftTab] = useState<LeftTab>('chats');
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [archivedConversations, setArchivedConversations] = useState<ConversationItem[]>([]);
  const [listFilter, setListFilter] = useState('');
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [typingByConv, setTypingByConv] = useState<Record<string, Record<string, string>>>({});
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [forwardMessage, setForwardMessage] = useState<ChatMessage | null>(null);

  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showOwnerPanel, setShowOwnerPanel] = useState(false);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showJoinGroupModal, setShowJoinGroupModal] = useState(false);
  const [showNewDirectModal, setShowNewDirectModal] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [directSearch, setDirectSearch] = useState('');
  const [directUsers, setDirectUsers] = useState<PublicUser[]>([]);

  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState('');
  const [inChatResults, setInChatResults] = useState<ChatMessage[]>([]);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [callHistory, setCallHistory] = useState<any[]>([]);
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const conversationsRef = useRef<ConversationItem[]>([]);

  useEffect(() => {
    activeConvIdRef.current = activeConvId;
    window.ProchatAndroid?.setActiveConversation?.(activeConvId || '');
  }, [activeConvId]);

  useEffect(() => {
    conversationsRef.current = [...conversations, ...archivedConversations];
  }, [conversations, archivedConversations]);

  const loadConversations = useCallback(async () => {
    try {
      const [activeList, archivedList] = await Promise.all([
        api.get<ConversationItem[]>('/api/conversations?archived=false'),
        api.get<ConversationItem[]>('/api/conversations?archived=true'),
      ]);
      setConversations(activeList);
      setArchivedConversations(archivedList);
    } catch {
      // ignore
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await api.get<{ items: NotificationItem[]; unreadCount: number }>(
        '/api/notifications'
      );
      setNotifications(res.items);
      setUnreadNotifCount(res.unreadCount);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadConversations();
    loadNotifications();
  }, [loadConversations, loadNotifications]);

  useEffect(() => {
    if (leftTab === 'calls') {
      api.get<any[]>('/api/calls/history').then(setCallHistory).catch(() => {});
    }
  }, [leftTab]);

  useEffect(() => {
    if (!showNewDirectModal) return;
    api
      .get<PublicUser[]>(`/api/users/search?q=${encodeURIComponent(directSearch)}`)
      .then(setDirectUsers)
      .catch(() => {});
  }, [showNewDirectModal, directSearch]);

  const allConversations = [...conversations, ...archivedConversations];
  const activeConversation = allConversations.find((c) => c.id === activeConvId) || null;

  const openConversation = useCallback(
    async (convId: string, jumpMessageId?: string) => {
      setActiveConvId(convId);
      setReplyTo(null);
      setEditingMessage(null);
      setInChatSearchOpen(false);
      setInChatQuery('');
      setInChatResults([]);
      setLoadingMessages(true);
      try {
        const res = await api.get<{ messages: ChatMessage[]; nextCursor: string | null }>(
          `/api/conversations/${convId}/messages?limit=40`
        );
        setMessages(res.messages);
        setNextCursor(res.nextCursor);
        await api.post(`/api/conversations/${convId}/read`).catch(() => {});
        setConversations((prev) =>
          prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
        );
        setTimeout(() => {
          if (jumpMessageId) {
            document
              .getElementById(`msg-${jumpMessageId}`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } else {
            messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
          }
        }, 60);
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Xabarlarni yuklab bo‘lmadi', 'error');
      } finally {
        setLoadingMessages(false);
      }
    },
    [showToast]
  );

  const loadOlderMessages = async () => {
    if (!activeConvId || !nextCursor) return;
    try {
      const res = await api.get<{ messages: ChatMessage[]; nextCursor: string | null }>(
        `/api/conversations/${activeConvId}/messages?limit=40&cursor=${encodeURIComponent(nextCursor)}`
      );
      setMessages((prev) => [...res.messages, ...prev]);
      setNextCursor(res.nextCursor);
    } catch {
      // ignore
    }
  };

  // Real-time Socket.IO event listeners
  useEffect(() => {
    if (!socket) return;

    const onNewMessage = (msg: ChatMessage) => {
      if (msg.senderId !== user?.id) {
        const conv = conversationsRef.current.find((c) => c.id === msg.conversationId);
        if (!conv?.isMuted && user?.settings?.soundEnabled !== false) {
          playMessageSound(true);
        }
      }
      if (msg.conversationId === activeConvIdRef.current) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
        if (msg.senderId !== user?.id) {
          api.post(`/api/conversations/${msg.conversationId}/read`).catch(() => {});
        }
      }
      loadConversations();
    };

    const onUpdatedMessage = (msg: ChatMessage) => {
      if (msg.conversationId === activeConvIdRef.current) {
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
      }
      loadConversations();
    };

    const onDeletedMessage = (payload: { conversationId: string; messageId: string }) => {
      if (payload.conversationId === activeConvIdRef.current) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === payload.messageId
              ? { ...m, isDeleted: true, isPinned: false, content: '', attachments: [] }
              : m
          )
        );
      }
      loadConversations();
    };

    const onMessageRead = (payload: {
      conversationId: string;
      readerId: string;
      messageIds: string[];
    }) => {
      if (payload.conversationId === activeConvIdRef.current) {
        const idSet = new Set(payload.messageIds);
        setMessages((prev) =>
          prev.map((m) =>
            idSet.has(m.id) && !m.readByIds.includes(payload.readerId)
              ? { ...m, readByIds: [...m.readByIds, payload.readerId] }
              : m
          )
        );
      }
    };

    const onMessageDelivered = (payload: {
      conversationId: string;
      messageId: string;
      userId: string;
    }) => {
      if (payload.conversationId === activeConvIdRef.current) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === payload.messageId && !m.deliveredToIds.includes(payload.userId)
              ? { ...m, deliveredToIds: [...m.deliveredToIds, payload.userId] }
              : m
          )
        );
      }
    };

    const onTypingUpdate = (payload: {
      conversationId: string;
      userId: string;
      fullName: string;
      isTyping: boolean;
    }) => {
      setTypingByConv((prev) => {
        const convMap = { ...(prev[payload.conversationId] || {}) };
        if (payload.isTyping) convMap[payload.userId] = payload.fullName;
        else delete convMap[payload.userId];
        return { ...prev, [payload.conversationId]: convMap };
      });
    };

    const onPresenceUpdate = (payload: {
      userId: string;
      isOnline: boolean;
      lastSeenAt: string;
    }) => {
      setConversations((prev) =>
        prev.map((c) =>
          c.peer && c.peer.id === payload.userId
            ? {
                ...c,
                peer: { ...c.peer, isOnline: payload.isOnline, lastSeenAt: payload.lastSeenAt },
              }
            : c
        )
      );
    };

    const onNotificationNew = (notif: NotificationItem) => {
      setNotifications((prev) => [notif, ...prev]);
      setUnreadNotifCount((c) => c + 1);
      if (
        !window.ProchatAndroid &&
        document.hidden &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(notif.title, {
            body: notif.body,
            tag: notif.id,
          });
        } catch {
          // ignore browser notification errors
        }
      }
    };

    const onConversationNew = () => {
      loadConversations();
    };

    socket.on('message:new', onNewMessage);
    socket.on('message:updated', onUpdatedMessage);
    socket.on('message:deleted', onDeletedMessage);
    socket.on('message:read', onMessageRead);
    socket.on('message:delivered', onMessageDelivered);
    socket.on('typing:update', onTypingUpdate);
    socket.on('presence:update', onPresenceUpdate);
    socket.on('notification:new', onNotificationNew);
    socket.on('conversation:new', onConversationNew);

    return () => {
      socket.off('message:new', onNewMessage);
      socket.off('message:updated', onUpdatedMessage);
      socket.off('message:deleted', onDeletedMessage);
      socket.off('message:read', onMessageRead);
      socket.off('message:delivered', onMessageDelivered);
      socket.off('typing:update', onTypingUpdate);
      socket.off('presence:update', onPresenceUpdate);
      socket.off('notification:new', onNotificationNew);
      socket.off('conversation:new', onConversationNew);
    };
  }, [socket, user?.id, loadConversations]);

  // Open conversation from Android notification tap or ?convId=... deep link
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialConvId = params.get('convId');
    if (initialConvId) {
      openConversation(initialConvId);
      window.history.replaceState({}, '', '/');
    }

    const onOpenConvEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<{ conversationId?: string }>).detail;
      if (detail?.conversationId) {
        openConversation(detail.conversationId);
      }
    };
    window.addEventListener('prochat:open-conversation', onOpenConvEvent);

    if (!window.ProchatAndroid && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }

    return () => {
      window.removeEventListener('prochat:open-conversation', onOpenConvEvent);
    };
  }, [openConversation]);

  // In-chat search
  useEffect(() => {
    if (!inChatSearchOpen || !activeConvId || !inChatQuery.trim()) {
      setInChatResults([]);
      return;
    }
    const t = setTimeout(() => {
      api
        .get<ChatMessage[]>(
          `/api/conversations/${activeConvId}/search?q=${encodeURIComponent(inChatQuery.trim())}`
        )
        .then(setInChatResults)
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [inChatSearchOpen, activeConvId, inChatQuery]);

  const startDirectChat = async (targetUserId: string) => {
    try {
      const res = await api.post<{ conversationId: string }>('/api/conversations/direct', {
        targetUserId,
      });
      await loadConversations();
      setLeftTab('chats');
      setShowNewDirectModal(false);
      await openConversation(res.conversationId);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Suhbat ochib bo‘lmadi', 'error');
    }
  };

  const handleJoinGroupByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    try {
      const res = await api.post<{ conversationId: string }>(
        `/api/groups/join/${encodeURIComponent(joinCode.trim())}`
      );
      setJoinCode('');
      setShowJoinGroupModal(false);
      await loadConversations();
      if (res.conversationId) {
        setLeftTab('chats');
        await openConversation(res.conversationId);
      }
      showToast('Guruhga muvaffaqiyatli qo‘shildingiz', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Guruh topilmadi', 'error');
    }
  };

  const handleSendMessage = async (payload: {
    type: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'FILE';
    content: string;
    replyToId?: string | null;
    attachments?: AttachmentItem[];
  }) => {
    if (!activeConvId) return;
    try {
      const created = await api.post<ChatMessage>(
        `/api/conversations/${activeConvId}/messages`,
        payload
      );
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
      loadConversations();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xabar yuborilmadi', 'error');
      throw err;
    }
  };

  const handleSaveEdit = async (messageId: string, content: string) => {
    if (!activeConvId) return;
    try {
      const updated = await api.patch<ChatMessage>(
        `/api/conversations/${activeConvId}/messages/${messageId}`,
        { content }
      );
      setMessages((prev) => prev.map((m) => (m.id === messageId ? updated : m)));
      loadConversations();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Tahrirlab bo‘lmadi', 'error');
    }
  };

  const handleDeleteMessage = async (msg: ChatMessage, scope: 'me' | 'everyone') => {
    if (!activeConvId) return;
    try {
      await api.delete(`/api/conversations/${activeConvId}/messages/${msg.id}?scope=${scope}`);
      if (scope === 'me') {
        setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msg.id ? { ...m, isDeleted: true, content: '', attachments: [] } : m
          )
        );
      }
      loadConversations();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'O‘chirib bo‘lmadi', 'error');
    }
  };

  const handlePinMessage = async (msg: ChatMessage) => {
    if (!activeConvId) return;
    try {
      const updated = await api.post<ChatMessage>(
        `/api/conversations/${activeConvId}/messages/${msg.id}/pin`
      );
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? updated : m)));
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const handleReactMessage = async (msg: ChatMessage, emoji: string) => {
    if (!activeConvId) return;
    try {
      const updated = await api.post<ChatMessage>(
        `/api/conversations/${activeConvId}/messages/${msg.id}/reactions`,
        { emoji }
      );
      if (updated) {
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? updated : m)));
      }
    } catch {
      // ignore
    }
  };

  const handleForwardConfirm = async (targetConversationIds: string[]) => {
    if (!activeConvId || !forwardMessage) return;
    try {
      await api.post(
        `/api/conversations/${activeConvId}/messages/${forwardMessage.id}/forward`,
        { targetConversationIds }
      );
      showToast('Xabar uzatildi', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Xatolik', 'error');
    }
  };

  const markNotifRead = async (id: string) => {
    await api.patch(`/api/notifications/${id}/read`).catch(() => {});
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setUnreadNotifCount((c) => Math.max(0, c - 1));
  };

  const markAllNotifsRead = async () => {
    await api.post('/api/notifications/read-all').catch(() => {});
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadNotifCount(0);
  };

  const totalUnreadChats = conversations.reduce((sum, c) => sum + c.unreadCount, 0);
  const displayedConversations = (leftTab === 'archived' ? archivedConversations : conversations).filter(
    (c) => {
      if (!listFilter.trim()) return true;
      const title = c.type === 'GROUP' ? c.group?.name || '' : c.peer?.fullName || '';
      return title.toLowerCase().includes(listFilter.toLowerCase());
    }
  );

  const pinnedMessages = messages.filter((m) => m.isPinned && !m.isDeleted);
  const latestPinned = pinnedMessages[pinnedMessages.length - 1] || null;
  const typingNames = activeConvId ? Object.values(typingByConv[activeConvId] || {}) : [];

  const isGroup = activeConversation?.type === 'GROUP';
  const myGroupRole = activeConversation?.group?.myRole;
  const canPin =
    !isGroup ||
    user?.role === 'OWNER' ||
    myGroupRole?.role === 'OWNER' ||
    myGroupRole?.role === 'ADMIN' ||
    Boolean(myGroupRole?.canPinMessages);
  const canDeleteForAll = (msg: ChatMessage) =>
    msg.senderId === user?.id ||
    user?.role === 'OWNER' ||
    myGroupRole?.role === 'OWNER' ||
    myGroupRole?.role === 'ADMIN' ||
    Boolean(myGroupRole?.canDeleteMessages);

  const groupDisabledReason =
    isGroup &&
    activeConversation?.group?.onlyAdminsCanMessage &&
    user?.role !== 'OWNER' &&
    myGroupRole?.role !== 'OWNER' &&
    myGroupRole?.role !== 'ADMIN' &&
    myGroupRole?.role !== 'MODERATOR'
      ? 'Ushbu guruhda faqat admin va moderatorlar xabar yubora oladi'
      : null;

  return (
    <div className="app-shell">
      {/* 1. LEFT NAVIGATION RAIL (Desktop) */}
      <nav
        aria-label="Asosiy menyu"
        className="hidden md:flex flex-col items-center justify-between w-[74px] shrink-0 py-4 bg-[var(--bg-rail)] border-r border-[var(--border-subtle)]"
      >
        <div className="flex flex-col items-center gap-4 w-full px-2">
          <div
            title={connected ? 'PROCHAT (Ulangan)' : 'PROCHAT (Ulanmoqda...)'}
            className="w-11 h-11 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-violet-600/30 relative"
          >
            <Sparkles className="w-5 h-5" />
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-[var(--bg-rail)] ${
                connected ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
          </div>

          <div className="flex flex-col items-center gap-1.5 w-full mt-2">
            <RailButton
              active={leftTab === 'chats'}
              onClick={() => setLeftTab('chats')}
              icon={<MessageSquare className="w-5 h-5" />}
              label="Suhbatlar"
              badge={totalUnreadChats}
            />
            <RailButton
              active={leftTab === 'contacts'}
              onClick={() => setLeftTab('contacts')}
              icon={<Users className="w-5 h-5" />}
              label="Kontaktlar"
            />
            <RailButton
              active={leftTab === 'calls'}
              onClick={() => setLeftTab('calls')}
              icon={<PhoneCall className="w-5 h-5" />}
              label="Qo‘ng‘iroqlar"
            />
            <RailButton
              active={leftTab === 'archived'}
              onClick={() => setLeftTab('archived')}
              icon={<Archive className="w-5 h-5" />}
              label="Arxiv"
              badge={archivedConversations.length}
            />
            <RailButton
              active={false}
              onClick={() => setShowGlobalSearch(true)}
              icon={<Search className="w-5 h-5" />}
              label="Qidirish"
            />
            <RailButton
              active={false}
              onClick={() => setShowNotifications(true)}
              icon={<Bell className="w-5 h-5" />}
              label="Bildirishnomalar"
              badge={unreadNotifCount}
            />
            {user?.role === 'OWNER' && (
              <RailButton
                active={false}
                onClick={() => setShowOwnerPanel(true)}
                icon={<ShieldCheck className="w-5 h-5 text-amber-400" />}
                label="Owner"
              />
            )}
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 px-2">
          <button
            type="button"
            onClick={toggleQuickTheme}
            title={resolvedTheme === 'dark' ? 'Yorug‘ rejim' : 'Qorong‘i rejim'}
            aria-label="Rang rejimini almashtirish"
            className="w-11 h-11 rounded-2xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
          >
            {resolvedTheme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title="Sozlamalar"
            aria-label="Sozlamalar"
            className="w-11 h-11 rounded-2xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
          >
            <Settings className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title="Profil"
            aria-label="Shaxsiy profil"
            className="mt-1 rounded-full"
          >
            <Avatar
              name={user?.profile?.fullName || user?.username || 'P'}
              src={user?.profile?.avatarUrl}
              size="sm"
              online
            />
          </button>
        </div>
      </nav>

      {/* 2. CONVERSATIONS / CONTACTS LIST COLUMN */}
      <section
        aria-label="Ro‘yxat paneli"
        className={`${
          activeConvId ? 'hidden md:flex' : 'flex'
        } flex-col w-full md:w-80 lg:w-[340px] shrink-0 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] pb-16 md:pb-0`}
      >
        {/* Top bar */}
        <div className="px-4 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-base font-extrabold tracking-tight text-[var(--text-primary)] truncate">
              {leftTab === 'chats' && 'Suhbatlar'}
              {leftTab === 'contacts' && 'Kontaktlar'}
              {leftTab === 'archived' && 'Arxivlangan suhbatlar'}
              {leftTab === 'calls' && 'Qo‘ng‘iroqlar tarixi'}
            </h1>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowGlobalSearch(true)}
              aria-label="Umumiy qidiruv"
              title="Umumiy qidiruv"
              className="md:hidden p-2 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowNewDirectModal(true)}
              aria-label="Yangi shaxsiy suhbat"
              title="Yangi shaxsiy suhbat"
              className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              <UserPlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowJoinGroupModal(true)}
              aria-label="Kod orqali guruhga qo‘shilish"
              title="Taklif kodi bilan guruhga qo‘shilish"
              className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              <Link2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowCreateGroup(true)}
              aria-label="Yangi guruh yaratish"
              title="Yangi guruh yaratish"
              className="p-2 rounded-xl bg-violet-600/20 text-violet-400 hover:bg-violet-600/30"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {leftTab === 'contacts' ? (
          <ContactsPanel
            onStartChat={startDirectChat}
            onStartCall={(target, type) => startCall(target, type, null)}
          />
        ) : leftTab === 'calls' ? (
          <div className="scroller flex-1 p-2 space-y-1">
            {callHistory.map((call) => {
              const isOutgoing = call.callerId === user?.id;
              const peer = isOutgoing ? call.callee : call.caller;
              const peerName = peer?.profile?.fullName || peer?.username || call.group?.name || 'Qo‘ng‘iroq';
              return (
                <div
                  key={call.id}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-2xl hover:bg-[var(--bg-surface-hover)]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={peerName} src={peer?.profile?.avatarUrl} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{peerName}</p>
                      <p className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
                        {call.status === 'MISSED' || call.status === 'REJECTED' ? (
                          <PhoneMissed className="w-3 h-3 text-rose-400" />
                        ) : (
                          <PhoneIncoming className="w-3 h-3 text-emerald-400" />
                        )}
                        <span>
                          {call.type === 'VIDEO' ? 'Video' : 'Audio'} •{' '}
                          {call.durationSec > 0 ? formatDuration(call.durationSec) : call.status}
                        </span>
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                    {formatTime(call.startedAt)}
                  </span>
                </div>
              );
            })}
            {callHistory.length === 0 && (
              <p className="text-xs text-[var(--text-muted)] text-center py-10">
                Qo‘ng‘iroqlar tarixi bo‘sh
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="p-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={listFilter}
                  onChange={(e) => setListFilter(e.target.value)}
                  placeholder="Suhbatlarni qidirish..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="scroller flex-1 px-2 pb-2 space-y-1">
              {displayedConversations.map((c) => {
                const title =
                  c.type === 'GROUP' ? c.group?.name || 'Guruh' : c.peer?.fullName || 'Foydalanuvchi';
                const avatar = c.type === 'GROUP' ? c.group?.avatarUrl : c.peer?.avatarUrl;
                const isSelected = c.id === activeConvId;
                const typingMap = typingByConv[c.id];
                const isTyping = typingMap && Object.keys(typingMap).length > 0;
                const activeVoiceCount =
                  c.type === 'GROUP' && c.group
                    ? (voiceParticipantsByGroup[c.group.id] || []).length
                    : 0;

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openConversation(c.id)}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-2xl text-left transition-all ${
                      isSelected
                        ? 'bg-gradient-to-r from-violet-600/20 to-indigo-600/15 border border-violet-500/35'
                        : 'hover:bg-[var(--bg-surface-hover)] border border-transparent'
                    }`}
                  >
                    <Avatar
                      name={title}
                      src={avatar}
                      size="md"
                      online={c.type === 'DIRECT' ? c.peer?.isOnline : undefined}
                      isGroup={c.type === 'GROUP'}
                    />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                          {title}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                          {c.lastMessage ? formatTime(c.lastMessage.createdAt) : ''}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-[var(--text-secondary)] truncate">
                          {isTyping ? (
                            <span className="text-violet-400 font-medium">Yozmoqda...</span>
                          ) : c.lastMessage ? (
                            c.lastMessage.type === 'VOICE' ? (
                              '🎤 Ovozli xabar'
                            ) : c.lastMessage.type === 'IMAGE' ? (
                              '🖼️ Rasm'
                            ) : c.lastMessage.type === 'VIDEO' ? (
                              '🎬 Video'
                            ) : c.lastMessage.type === 'FILE' ? (
                              '📎 Hujjat'
                            ) : (
                              c.lastMessage.content
                            )
                          ) : (
                            'Yangi suhbat'
                          )}
                        </p>

                        <div className="flex items-center gap-1 shrink-0">
                          {activeVoiceCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold flex items-center gap-0.5">
                              <Radio className="w-2.5 h-2.5" />
                              {activeVoiceCount}
                            </span>
                          )}
                          {c.unreadCount > 0 && (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">
                              {c.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}

              {displayedConversations.length === 0 && (
                <div className="py-12 px-4 text-center space-y-2">
                  <p className="text-xs text-[var(--text-muted)]">
                    {leftTab === 'archived' ? 'Arxivlangan suhbatlar yo‘q' : 'Hozircha suhbatlar yo‘q'}
                  </p>
                  {leftTab === 'chats' && (
                    <button
                      type="button"
                      onClick={() => setShowNewDirectModal(true)}
                      className="px-3.5 py-2 rounded-xl bg-violet-600/20 text-violet-300 text-xs font-semibold"
                    >
                      Suhbat boshlash
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* 3. MAIN CHAT AREA */}
      <main
        className={`${
          activeConvId ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 h-full relative`}
      >
        {activeConversation ? (
          <>
            {/* Chat Header */}
            <header className="px-3 sm:px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveConvId(null)}
                  aria-label="Orqaga"
                  className="md:hidden p-2 rounded-xl hover:bg-[var(--bg-surface-hover)]"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowInfoDrawer((p) => !p)}
                  className="flex items-center gap-3 min-w-0 text-left"
                >
                  <Avatar
                    name={
                      activeConversation.type === 'GROUP'
                        ? activeConversation.group?.name || 'Guruh'
                        : activeConversation.peer?.fullName || 'Foydalanuvchi'
                    }
                    src={
                      activeConversation.type === 'GROUP'
                        ? activeConversation.group?.avatarUrl
                        : activeConversation.peer?.avatarUrl
                    }
                    size="md"
                    online={
                      activeConversation.type === 'DIRECT'
                        ? activeConversation.peer?.isOnline
                        : undefined
                    }
                    isGroup={activeConversation.type === 'GROUP'}
                  />
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate">
                      {activeConversation.type === 'GROUP'
                        ? activeConversation.group?.name
                        : activeConversation.peer?.fullName}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      {typingNames.length > 0 ? (
                        <span className="text-violet-400 font-medium">
                          {typingNames.join(', ')} yozmoqda...
                        </span>
                      ) : activeConversation.type === 'GROUP' ? (
                        `${activeConversation.group?.memberCount || 0} ta a’zo`
                      ) : (
                        formatLastSeen(
                          activeConversation.peer?.lastSeenAt || null,
                          Boolean(activeConversation.peer?.isOnline)
                        )
                      )}
                    </p>
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                {activeConversation.type === 'DIRECT' &&
                  activeConversation.peer &&
                  activeConversation.peer.canCall && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          startCall(activeConversation.peer!, 'AUDIO', activeConversation.id)
                        }
                        title="Ovozli qo‘ng‘iroq"
                        aria-label="Ovozli qo‘ng‘iroq"
                        className="p-2.5 rounded-xl text-[var(--text-secondary)] hover:text-emerald-400 hover:bg-[var(--bg-surface-hover)] transition-colors"
                      >
                        <Phone className="w-4 h-4 sm:w-5 sm:h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          startCall(activeConversation.peer!, 'VIDEO', activeConversation.id)
                        }
                        title="Video qo‘ng‘iroq"
                        aria-label="Video qo‘ng‘iroq"
                        className="p-2.5 rounded-xl text-[var(--text-secondary)] hover:text-violet-400 hover:bg-[var(--bg-surface-hover)] transition-colors"
                      >
                        <Video className="w-4 h-4 sm:w-5 sm:h-5" />
                      </button>
                    </>
                  )}
                <button
                  type="button"
                  onClick={() => setInChatSearchOpen((p) => !p)}
                  title="Suhbat ichida qidirish"
                  aria-label="Suhbat ichida qidirish"
                  className={`p-2.5 rounded-xl transition-colors ${
                    inChatSearchOpen
                      ? 'bg-violet-600/20 text-violet-400'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <Search className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowInfoDrawer((p) => !p)}
                  title="Ma’lumot"
                  aria-label="Suhbat ma’lumotlari"
                  className={`p-2.5 rounded-xl transition-colors ${
                    showInfoDrawer
                      ? 'bg-violet-600/20 text-violet-400'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <Info className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </div>
            </header>

            {/* Group Voice Room Bar */}
            {activeConversation.type === 'GROUP' && activeConversation.group && (
              <GroupVoicePanel
                groupId={activeConversation.group.id}
                groupName={activeConversation.group.name}
                myRole={activeConversation.group.myRole}
              />
            )}

            {/* Pinned message bar */}
            {latestPinned && (
              <div className="px-4 py-2 bg-[var(--bg-surface-2)]/90 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    document
                      .getElementById(`msg-${latestPinned.id}`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                  }
                  className="flex items-center gap-2 min-w-0 text-left flex-1"
                >
                  <Pin className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  <span className="font-semibold text-violet-400 shrink-0">Mahkamlangan:</span>
                  <span className="truncate text-[var(--text-secondary)]">
                    {latestPinned.content || 'Media xabar'}
                  </span>
                </button>
              </div>
            )}

            {/* In-chat search bar */}
            {inChatSearchOpen && (
              <div className="px-4 py-2.5 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] space-y-2">
                <input
                  type="search"
                  autoFocus
                  value={inChatQuery}
                  onChange={(e) => setInChatQuery(e.target.value)}
                  placeholder="Ushbu suhbat ichidan xabar qidirish..."
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                />
                {inChatResults.length > 0 && (
                  <div className="max-h-36 overflow-y-auto scroller space-y-1">
                    {inChatResults.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          document
                            .getElementById(`msg-${r.id}`)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                        className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] text-xs flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{r.content}</span>
                        <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                          {formatTime(r.createdAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Messages Timeline */}
            <div className="scroller flex-1 py-4 space-y-1">
              {nextCursor && (
                <div className="flex justify-center pb-3">
                  <button
                    type="button"
                    onClick={loadOlderMessages}
                    className="px-3.5 py-1.5 rounded-full bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-hover)] text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Oldingi xabarlarni yuklash
                  </button>
                </div>
              )}

              {loadingMessages && messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
                  Xabarlar yuklanmoqda...
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[var(--text-muted)]">
                  <MessageSquare className="w-10 h-10 mb-2 opacity-40" />
                  <p className="text-sm font-semibold text-[var(--text-secondary)]">
                    Hali xabarlar yo‘q
                  </p>
                  <p className="text-xs mt-1">Birinchi xabarni yuborib muloqotni boshlang!</p>
                </div>
              ) : (
                messages.map((msg) => (
                  <MessageBubble
                    key={msg.id}
                    message={msg}
                    isOwn={msg.senderId === user?.id}
                    isGroup={Boolean(isGroup)}
                    canPin={canPin}
                    canDeleteForAll={canDeleteForAll(msg)}
                    onReply={(m) => {
                      setEditingMessage(null);
                      setReplyTo(m);
                    }}
                    onEdit={(m) => {
                      setReplyTo(null);
                      setEditingMessage(m);
                    }}
                    onDelete={handleDeleteMessage}
                    onPin={handlePinMessage}
                    onForward={(m) => setForwardMessage(m)}
                    onReact={handleReactMessage}
                    onJumpToMessage={(id) =>
                      document
                        .getElementById(`msg-${id}`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    }
                    onPreviewImage={(url, name) => setPreviewImage({ url, name })}
                  />
                ))
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Message Input */}
            <MessageInput
              conversationId={activeConversation.id}
              replyTo={replyTo}
              editingMessage={editingMessage}
              disabledReason={groupDisabledReason}
              onClearReply={() => setReplyTo(null)}
              onClearEdit={() => setEditingMessage(null)}
              onSend={handleSendMessage}
              onSaveEdit={handleSaveEdit}
            />
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-violet-600/20 to-indigo-600/20 border border-violet-500/30 flex items-center justify-center mb-4">
              <Sparkles className="w-9 h-9 text-violet-400" />
            </div>
            <h2 className="text-xl font-extrabold text-[var(--text-primary)]">
              PROCHAT ga xush kelibsiz!
            </h2>
            <p className="text-sm text-[var(--text-secondary)] max-w-sm mt-2">
              Chap paneldan suhbatni tanlang yoki yangi shaxsiy yoxud guruh suhbatini boshlang.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
              <button
                type="button"
                onClick={() => setShowNewDirectModal(true)}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold shadow-lg shadow-violet-600/25"
              >
                Yangi suhbat
              </button>
              <button
                type="button"
                onClick={() => setShowCreateGroup(true)}
                className="px-4 py-2.5 rounded-xl bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-subtle)]"
              >
                Guruh yaratish
              </button>
            </div>
          </div>
        )}
      </main>

      {/* 4. COLLAPSIBLE RIGHT INFO DRAWER */}
      <RightInfoDrawer
        open={showInfoDrawer}
        onClose={() => setShowInfoDrawer(false)}
        conversation={activeConversation}
        onRefreshConversations={loadConversations}
        onLeaveGroup={() => {
          setActiveConvId(null);
          loadConversations();
        }}
      />

      {/* MOBILE BOTTOM NAVIGATION */}
      {!activeConvId && (
        <nav
          aria-label="Mobil menyu"
          className="md:hidden fixed bottom-0 inset-x-0 z-20 glass-panel border-t border-[var(--border-subtle)] flex items-center justify-around py-2 px-2"
        >
          <MobileNavBtn
            active={leftTab === 'chats'}
            onClick={() => setLeftTab('chats')}
            icon={<MessageSquare className="w-5 h-5" />}
            label="Suhbatlar"
            badge={totalUnreadChats}
          />
          <MobileNavBtn
            active={leftTab === 'contacts'}
            onClick={() => setLeftTab('contacts')}
            icon={<Users className="w-5 h-5" />}
            label="Kontaktlar"
          />
          <MobileNavBtn
            active={false}
            onClick={() => setShowNotifications(true)}
            icon={<Bell className="w-5 h-5" />}
            label="Xabarlar"
            badge={unreadNotifCount}
          />
          {user?.role === 'OWNER' && (
            <MobileNavBtn
              active={false}
              onClick={() => setShowOwnerPanel(true)}
              icon={<ShieldCheck className="w-5 h-5 text-amber-400" />}
              label="Owner"
            />
          )}
          <MobileNavBtn
            active={false}
            onClick={() => setShowSettings(true)}
            icon={<Settings className="w-5 h-5" />}
            label="Sozlamalar"
          />
        </nav>
      )}

      {/* MODALS & OVERLAYS */}
      <CallOverlay />

      <ForwardModal
        open={Boolean(forwardMessage)}
        onClose={() => setForwardMessage(null)}
        message={forwardMessage}
        conversations={conversations}
        onConfirm={handleForwardConfirm}
      />

      <CreateGroupModal
        open={showCreateGroup}
        onClose={() => setShowCreateGroup(false)}
        onCreated={async (convId) => {
          await loadConversations();
          setLeftTab('chats');
          await openConversation(convId);
        }}
      />

      <SettingsModal open={showSettings} onClose={() => setShowSettings(false)} />

      {user?.role === 'OWNER' && (
        <OwnerAdminModal open={showOwnerPanel} onClose={() => setShowOwnerPanel(false)} />
      )}

      <GlobalSearchModal
        open={showGlobalSearch}
        onClose={() => setShowGlobalSearch(false)}
        onOpenConversation={(convId, msgId) => {
          setLeftTab('chats');
          openConversation(convId, msgId);
        }}
        onStartDirectChat={startDirectChat}
      />

      <NotificationsModal
        open={showNotifications}
        onClose={() => setShowNotifications(false)}
        notifications={notifications}
        onMarkRead={markNotifRead}
        onMarkAllRead={markAllNotifsRead}
        onOpenConversation={(convId) => {
          setLeftTab('chats');
          openConversation(convId);
        }}
      />

      {/* New Direct Chat Modal */}
      <ModalDialog
        open={showNewDirectModal}
        onClose={() => setShowNewDirectModal(false)}
        title="Yangi shaxsiy suhbat"
        maxWidthClass="max-w-md"
      >
        <input
          type="search"
          autoFocus
          value={directSearch}
          onChange={(e) => setDirectSearch(e.target.value)}
          placeholder="Ism yoki @username bo‘yicha qidirish..."
          className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm mb-3"
        />
        <div className="space-y-1.5 max-h-72 overflow-y-auto scroller">
          {directUsers.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => startDirectChat(u.id)}
              className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[var(--bg-surface-hover)] text-left"
            >
              <Avatar name={u.fullName} src={u.avatarUrl} size="sm" online={u.isOnline} />
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{u.fullName}</p>
                <p className="text-xs text-[var(--text-secondary)] truncate">@{u.username}</p>
              </div>
            </button>
          ))}
          {directUsers.length === 0 && (
            <p className="text-xs text-[var(--text-muted)] text-center py-6">
              Foydalanuvchi topilmadi
            </p>
          )}
        </div>
      </ModalDialog>

      {/* Join Group by Invite Code Modal */}
      <ModalDialog
        open={showJoinGroupModal}
        onClose={() => setShowJoinGroupModal(false)}
        title="Guruhga taklif kodi bilan qo‘shilish"
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleJoinGroupByCode} className="space-y-4">
          <div>
            <label htmlFor="join-group-code" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Guruh taklif kodi
            </label>
            <input
              id="join-group-code"
              type="text"
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Masalan: A7B9K2P4Q1"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm uppercase font-mono"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-semibold"
          >
            Guruhga qo‘shilish
          </button>
        </form>
      </ModalDialog>

      {/* Image Lightbox Modal */}
      <ModalDialog
        open={Boolean(previewImage)}
        onClose={() => setPreviewImage(null)}
        title={previewImage?.name || 'Rasm'}
        maxWidthClass="max-w-3xl"
      >
        {previewImage && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={previewImage.url}
              alt={previewImage.name}
              className="max-h-[70dvh] w-auto rounded-xl object-contain"
            />
            <a
              href={previewImage.url}
              download={previewImage.name}
              className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
            >
              Yuklab olish
            </a>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}

function RailButton({
  active,
  onClick,
  icon,
  label,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`relative w-12 h-11 rounded-2xl flex items-center justify-center transition-all cursor-pointer ${
        active
          ? 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-lg shadow-violet-600/25'
          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
      }`}
    >
      {icon}
      {badge !== undefined && badge > 0 && (
        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  );
}

function MobileNavBtn({
  active,
  onClick,
  icon,
  label,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl ${
        active ? 'text-violet-400' : 'text-[var(--text-secondary)]'
      }`}
    >
      {icon}
      <span className="text-[10px] font-semibold">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="absolute top-0 right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
          {badge}
        </span>
      )}
    </button>
  );
}
