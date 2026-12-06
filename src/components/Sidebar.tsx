import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  MessageSquare,
  Folder,
  FolderKanban,
  FolderInput,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Trash2,
  Settings,
  Shield,
  LogOut,
  Pencil,
  Sparkles,
  X,
  BarChart3,
  BookOpen,
  Briefcase,
  Check,
  GripVertical,
  Languages,
  Moon,
  MoreVertical,
  Sun,
} from 'lucide-react';
import type { ChatThread, ProjectItem, UsageLogEntry, UserProfile } from '../types';
import { useI18n } from '../i18n';
import { formatTokensCompact } from './UsageReportView';

interface SidebarProps {
  profile: UserProfile;
  chats: ChatThread[];
  projects: ProjectItem[];
  usageLogs: UsageLogEntry[];
  activeChatId: string | null;
  activeProjectId: string | null;
  pendingCount?: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onNewChat: (projectId?: string | null) => void;
  onSelectChat: (chatId: string) => void;
  onDeleteChat: (chatId: string) => void;
  onRenameChat: (chatId: string, newTitle: string) => void;
  onMoveChatToProject: (chatId: string, projectId: string | null) => void;
  onCreateProject: () => void;
  onEditProject: (project: ProjectItem) => void;
  onGoHome: () => void;
  onOpenCowork: () => void;
  onOpenGuide: () => void;
  onOpenUsage: () => void;
  onOpenSettings: () => void;
  onOpenAdmin: () => void;
  onSignOut: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  profile,
  chats,
  projects,
  usageLogs,
  activeChatId,
  activeProjectId,
  pendingCount = 0,
  darkMode,
  onToggleDarkMode,
  mobileOpen,
  onCloseMobile,
  onNewChat,
  onSelectChat,
  onDeleteChat,
  onRenameChat,
  onMoveChatToProject,
  onCreateProject,
  onEditProject,
  onGoHome,
  onOpenCowork,
  onOpenGuide,
  onOpenUsage,
  onOpenSettings,
  onOpenAdmin,
  onSignOut,
}) => {
  const { lang, toggleLang, t } = useI18n();
  const isFa = lang === 'fa';
  const [search, setSearch] = useState('');
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [draggingChatId, setDraggingChatId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null); // projectId or '__unfiled__'
  const [addingToProjectId, setAddingToProjectId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    chat: ChatThread;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  const openChatContextMenu = (e: React.MouseEvent, chat: ChatThread) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 224;
    const menuHeight = 280;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ chat, x: Math.max(8, x), y: Math.max(8, y) });
  };

  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.lastMessagePreview.toLowerCase().includes(q)
    );
  }, [chats, search]);

  const unfiledChats = useMemo(
    () => filteredChats.filter((c) => !c.projectId),
    [filteredChats]
  );

  const groupedUnfiled = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86400_000;
    const startOf7Days = startOfToday - 7 * 86400_000;

    const buckets: Array<{ key: string; labelEn: string; labelFa: string; items: ChatThread[] }> = [
      { key: 'today', labelEn: 'Today', labelFa: 'امروز', items: [] },
      { key: 'yesterday', labelEn: 'Yesterday', labelFa: 'دیروز', items: [] },
      { key: 'week', labelEn: 'Previous 7 Days', labelFa: '۷ روز گذشته', items: [] },
      { key: 'older', labelEn: 'Older', labelFa: 'قدیمی‌تر', items: [] },
    ];
    for (const c of unfiledChats) {
      const ts = c.updatedAt || c.createdAt || 0;
      if (ts >= startOfToday) buckets[0].items.push(c);
      else if (ts >= startOfYesterday) buckets[1].items.push(c);
      else if (ts >= startOf7Days) buckets[2].items.push(c);
      else buckets[3].items.push(c);
    }
    return buckets.filter((b) => b.items.length > 0);
  }, [unfiledChats]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const usedToday = profile.dailyUsage.date === todayStr ? profile.dailyUsage.count : 0;
  const quotaPct =
    profile.role === 'admin'
      ? 0
      : Math.min(100, Math.round((usedToday / Math.max(1, profile.dailyLimit)) * 100));

  const tokenSummary = useMemo(() => {
    let total = 0;
    let today = 0;
    for (const l of usageLogs) {
      total += l.totalTokens;
      if (l.date === todayStr) today += l.totalTokens;
    }
    return { total, today };
  }, [usageLogs, todayStr]);

  const toggleProject = (id: string) => {
    setExpandedProjects((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  const renderChatRow = (chat: ChatThread) => {
    const isActive = chat.id === activeChatId;
    const isRenaming = renamingId === chat.id;
    const isDragging = draggingChatId === chat.id;

    return (
      <div
        key={chat.id}
        draggable={!isRenaming}
        onDragStart={(e) => {
          setDraggingChatId(chat.id);
          e.dataTransfer.setData('text/plain', chat.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          setDraggingChatId(null);
          setDragOverTarget(null);
        }}
        onContextMenu={(e) => openChatContextMenu(e, chat)}
        className={`group flex items-center gap-1.5 px-2 py-1 rounded-lg text-[13px] leading-snug transition-all ${
          isDragging ? 'opacity-45 scale-[0.98]' : ''
        } ${
          isActive
            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-2xs border border-[var(--border-subtle)]'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/70 hover:text-[var(--text-primary)]'
        }`}
      >
        <GripVertical className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-45 cursor-grab hidden sm:block" />
        <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-65" />
        {isRenaming ? (
          <input
            autoFocus
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            onBlur={() => {
              if (renameText.trim()) onRenameChat(chat.id, renameText.trim());
              setRenamingId(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (renameText.trim()) onRenameChat(chat.id, renameText.trim());
                setRenamingId(null);
              } else if (e.key === 'Escape') {
                setRenamingId(null);
              }
            }}
            className="flex-1 min-w-0 bg-[var(--bg-canvas)] px-1.5 py-0.5 rounded text-xs text-[var(--text-primary)] focus:outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              onSelectChat(chat.id);
              onCloseMobile();
            }}
            className="flex-1 min-w-0 text-start truncate text-[13px] cursor-pointer"
          >
            {chat.title}
          </button>
        )}

        {!isRenaming && (
          <>
            {/* Mobile Always-Accessible Menu Trigger (touch screens have no hover!) */}
            <button
              type="button"
              onClick={(e) => openChatContextMenu(e, chat)}
              className="lg:hidden p-1 rounded-md text-[var(--text-secondary)] active:bg-[var(--bg-elevated)] cursor-pointer shrink-0"
              aria-label="Chat actions"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>

            <div className="hidden lg:group-hover:flex items-center gap-0.5 shrink-0">
              {projects.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => openChatContextMenu(e, chat)}
                  className="p-1 rounded-md hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
                  title={isFa ? 'انتقال به پوشه / پروژه' : 'Move to folder / project'}
                >
                  <FolderInput className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingId(chat.id);
                  setRenameText(chat.title);
                }}
                className="p-1 rounded-md hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] cursor-pointer"
                title={isFa ? 'تغییر نام' : 'Rename'}
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteChat(chat.id);
                }}
                className="p-1 rounded-md hover:bg-[var(--bg-elevated)] hover:text-red-500 text-[var(--text-secondary)] cursor-pointer"
                title={isFa ? 'حذف گفتگو' : 'Delete chat'}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const sidebarContent = (
    <aside className="flex flex-col h-full w-[84vw] max-w-[320px] lg:w-72 bg-[var(--bg-sidebar)] border-e border-[var(--border-subtle)] select-none pt-safe pb-safe">
      {/* Top Brand & New Chat */}
      <div className="p-3.5 space-y-3">
        <div className="flex items-center justify-between px-1">
          <button
            type="button"
            onClick={() => {
              onGoHome();
              onCloseMobile();
            }}
            className="flex items-center gap-2 rounded-xl px-1.5 py-1 -ms-1.5 hover:bg-[var(--bg-surface)] active:scale-[0.98] transition-all cursor-pointer group"
            title={isFa ? 'بازگشت به صفحه اول' : 'Go to Home'}
          >
            <div className="w-7 h-7 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center shadow-2xs group-hover:scale-105 transition-transform">
              <Sparkles className="w-4 h-4" />
            </div>
            <span className="font-serif-display text-lg font-medium text-[var(--text-primary)]">
              Hearth AI
            </span>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onNewChat(null);
            onCloseMobile();
          }}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium shadow-2xs transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {t('newChat')}
        </button>

        {/* Search */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchChats')}
            className="w-full ps-8.5 pe-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25"
          />
        </div>
      </div>

      {/* Scrollable Projects & Chats */}
      <div className="flex-1 overflow-y-auto scroll-touch px-2.5 pb-3 space-y-3.5">
        {/* Folders & Projects Section */}
        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {t('projects')}
            </span>
            <button
              type="button"
              onClick={onCreateProject}
              className="p-1 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
              title="New Project or Folder"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {projects.length === 0 ? (
            <button
              type="button"
              onClick={onCreateProject}
              className="w-full text-left px-3 py-2.5 rounded-xl border border-dashed border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)]/50 transition-colors cursor-pointer"
            >
              + Create a Project with custom instructions & PDFs
            </button>
          ) : (
            <div className="space-y-1">
              {projects.map((proj) => {
                const isExpanded = expandedProjects[proj.id] ?? true;
                const projChats = filteredChats.filter((c) => c.projectId === proj.id);
                const isProjActive = activeProjectId === proj.id && !activeChatId;
                const isDropOver = dragOverTarget === proj.id;
                const isPickingChats = addingToProjectId === proj.id;
                const availableToAdd = chats.filter((c) => c.projectId !== proj.id);

                return (
                  <div
                    key={proj.id}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverTarget !== proj.id) setDragOverTarget(proj.id);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragOverTarget((cur) => (cur === proj.id ? null : cur));
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const droppedChatId =
                        e.dataTransfer.getData('text/plain') || draggingChatId;
                      setDragOverTarget(null);
                      setDraggingChatId(null);
                      if (droppedChatId) {
                        onMoveChatToProject(droppedChatId, proj.id);
                        setExpandedProjects((prev) => ({ ...prev, [proj.id]: true }));
                      }
                    }}
                    className={`rounded-xl transition-all ${
                      isDropOver
                        ? 'ring-2 ring-[var(--accent)] bg-[var(--accent)]/10'
                        : ''
                    }`}
                  >
                    <div
                      className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                        isProjActive
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface)]/70'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleProject(proj.id)}
                        className="p-0.5 text-[var(--text-secondary)] cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {proj.type === 'project' ? (
                        <FolderKanban
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: proj.color }}
                        />
                      ) : (
                        <Folder
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: proj.color }}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onNewChat(proj.id);
                          onCloseMobile();
                        }}
                        className="flex-1 min-w-0 text-start truncate cursor-pointer"
                        title={isFa ? `گفتگوی جدید در ${proj.name}` : `New chat in ${proj.name}`}
                      >
                        {proj.name}
                      </button>
                      <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAddingToProjectId((cur) => (cur === proj.id ? null : proj.id));
                            setExpandedProjects((prev) => ({ ...prev, [proj.id]: true }));
                          }}
                          className={`p-1 rounded hover:bg-[var(--bg-elevated)] cursor-pointer ${
                            isPickingChats
                              ? 'text-[var(--accent)] bg-[var(--bg-elevated)]'
                              : 'text-[var(--text-secondary)]'
                          }`}
                          title={isFa ? 'افزودن چت‌های موجود به این پوشه' : 'Add existing chats to folder'}
                        >
                          <FolderPlus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onNewChat(proj.id);
                            onCloseMobile();
                          }}
                          className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] cursor-pointer"
                          title={isFa ? 'چت جدید در این پوشه' : 'New chat in folder'}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditProject(proj)}
                          className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] cursor-pointer"
                          title={isFa ? 'تنظیمات پوشه' : 'Edit folder & files'}
                        >
                          <Settings className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Inline "Add existing chats to folder" picker */}
                    {isPickingChats && (
                      <div className="mx-2 my-1.5 p-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)]/35 space-y-1 shadow-2xs">
                        <div className="flex items-center justify-between text-[10px] font-semibold text-[var(--text-secondary)] px-1">
                          <span>
                            {isFa ? `افزودن چت به «${proj.name}»` : `Add chats to "${proj.name}"`}
                          </span>
                          <button
                            type="button"
                            onClick={() => setAddingToProjectId(null)}
                            className="hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                        {availableToAdd.length === 0 ? (
                          <div className="text-[11px] text-[var(--text-secondary)] px-1 py-1">
                            {isFa ? 'چت دیگری برای افزودن نیست.' : 'No other chats to add.'}
                          </div>
                        ) : (
                          <div className="max-h-36 overflow-y-auto space-y-0.5">
                            {availableToAdd.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => onMoveChatToProject(c.id, proj.id)}
                                className="w-full text-start flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[11px] text-[var(--text-primary)] cursor-pointer"
                              >
                                <span className="truncate">{c.title}</span>
                                <Plus className="w-3 h-3 text-[var(--accent)] shrink-0" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {isExpanded && projChats.length > 0 && (
                      <div className="ms-3.5 ps-2 border-s border-[var(--border-subtle)] mt-0.5 space-y-px">
                        {projChats.map(renderChatRow)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Unfiled Chats (also accepts drag-drop to remove from folder) */}
        <div
          onDragOver={(e) => {
            if (!draggingChatId) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (dragOverTarget !== '__unfiled__') setDragOverTarget('__unfiled__');
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragOverTarget((cur) => (cur === '__unfiled__' ? null : cur));
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            const droppedChatId = e.dataTransfer.getData('text/plain') || draggingChatId;
            setDragOverTarget(null);
            setDraggingChatId(null);
            if (droppedChatId) {
              onMoveChatToProject(droppedChatId, null);
            }
          }}
          className={`rounded-xl transition-all ${
            dragOverTarget === '__unfiled__'
              ? 'ring-2 ring-[var(--accent)]/60 bg-[var(--accent)]/6 p-1'
              : ''
          }`}
        >
          <div className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)] flex items-center justify-between">
            <span>{t('recentChats')}</span>
            {draggingChatId && (
              <span className="text-[10px] font-normal text-[var(--accent)]">
                {isFa ? 'رها کنید برای خارج کردن' : 'Drop to unfile'}
              </span>
            )}
          </div>
          {unfiledChats.length === 0 ? (
            <p className="px-2.5 text-xs text-[var(--text-secondary)]/80">
              {search ? '—' : t('noChatsYet')}
            </p>
          ) : (
            <div className="space-y-2.5">
              {groupedUnfiled.map((bucket) => (
                <div key={bucket.key} className="space-y-px">
                  {groupedUnfiled.length > 1 && (
                    <div className="px-2 pb-0.5 text-[10px] font-medium text-[var(--text-secondary)]/75">
                      {isFa ? bucket.labelFa : bucket.labelEn}
                    </div>
                  )}
                  {bucket.items.map(renderChatRow)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Footer: Mobile Quick Controls, Guide, Token Meter, Quota, Admin, Settings, Profile */}
      <div className="p-3 border-t border-[var(--border-subtle)] space-y-2">
        {/* Mobile Quick Controls Bar (Cowork, Language, Dark/Light) */}
        <div className="grid grid-cols-3 gap-1.5 lg:hidden">
          <button
            type="button"
            onClick={() => {
              onOpenCowork();
              onCloseMobile();
            }}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-[var(--bg-surface)] active:scale-95 border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] transition-transform cursor-pointer"
          >
            <Briefcase className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Cowork</span>
          </button>
          <button
            type="button"
            onClick={toggleLang}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-[var(--bg-surface)] active:scale-95 border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] transition-transform cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{isFa ? 'English' : 'فارسی'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-[var(--bg-surface)] active:scale-95 border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] transition-transform cursor-pointer"
          >
            {darkMode ? (
              <Sun className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-[var(--accent)]" />
            )}
            <span>{darkMode ? (isFa ? 'روشن' : 'Light') : isFa ? 'تیره' : 'Dark'}</span>
          </button>
        </div>

        {/* Bilingual Guide & Help Shortcut */}
        <button
          type="button"
          onClick={() => {
            onOpenGuide();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] transition-colors cursor-pointer"
          title={isFa ? 'راهنمای کامل امکانات و کلیدهای API' : 'Complete Guide: Features, API Keys & Tips'}
        >
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
            <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{isFa ? 'راهنمای امکانات و کلیدها' : 'Guide & How It Works'}</span>
          </span>
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
            {isFa ? 'FA / EN' : 'EN / فا'}
          </span>
        </button>

        {/* Compact Token Usage Meter + Report Shortcut */}
        <button
          type="button"
          onClick={() => {
            onOpenUsage();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] transition-colors cursor-pointer"
          title={lang === 'fa' ? 'مشاهده گزارش کامل مصرف توکن' : 'View detailed token usage report'}
        >
          <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
            <BarChart3 className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{lang === 'fa' ? 'مصرف توکن' : 'Tokens'}</span>
          </span>
          <span className="font-mono-code font-semibold text-[var(--text-primary)]">
            {formatTokensCompact(tokenSummary.total)}
            <span className="text-[10px] font-normal text-[var(--text-secondary)] ms-1">
              ({lang === 'fa' ? 'امروز' : 'today'} {formatTokensCompact(tokenSummary.today)})
            </span>
          </span>
        </button>

        {profile.role !== 'admin' && (
          <div className="px-2.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-1">
              <span>{t('dailyQuota')}</span>
              <span className="font-medium text-[var(--text-primary)]">
                {usedToday} / {profile.dailyLimit}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all"
                style={{ width: `${quotaPct}%` }}
              />
            </div>
          </div>
        )}

        {profile.role === 'admin' && (
          <button
            type="button"
            onClick={() => {
              onOpenAdmin();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--accent)]" />
              {t('adminPanel')}
            </span>
            {pendingCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                {pendingCount} pending
              </span>
            )}
          </button>
        )}

        <div className="flex items-center justify-between gap-2 px-1.5 pt-1">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] font-semibold text-xs flex items-center justify-center shrink-0">
              {profile.displayName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {profile.displayName}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] truncate">
                {profile.email}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onOpenSettings}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
              title={t('settingsAndMemory')}
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-red-500 hover:bg-[var(--bg-surface)] cursor-pointer"
              title={t('signOut')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop Static Sidebar */}
      <div className="hidden lg:block h-full shrink-0">{sidebarContent}</div>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px] animate-fade-in"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full animate-drawer-in shadow-2xl">{sidebarContent}</div>
        </div>
      )}

      {/* Chat Actions: Native Bottom Sheet on Mobile (< sm) + Floating Context Menu on Desktop (sm+) */}
      {contextMenu && (
        <>
          {/* Mobile Native Bottom Action Sheet */}
          <div className="fixed inset-0 z-50 sm:hidden flex flex-col justify-end">
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-[2px] animate-fade-in"
              onClick={() => setContextMenu(null)}
            />
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 rounded-t-3xl bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] shadow-2xl p-4 pb-safe space-y-3 animate-sheet-up max-h-[82dvh] overflow-y-auto scroll-touch"
            >
              <div className="w-10 h-1 rounded-full bg-[var(--border-subtle)] mx-auto" />
              <div className="text-sm font-semibold text-[var(--text-primary)] truncate px-1">
                {contextMenu.chat.title}
              </div>

              <div className="space-y-1">
                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  {isFa ? 'انتقال به پوشه / پروژه' : 'Move to Folder / Project'}
                </div>
                {projects.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setContextMenu(null);
                      onCreateProject();
                    }}
                    className="w-full text-start flex items-center gap-2.5 px-3 py-3 rounded-2xl bg-[var(--bg-elevated)] text-[var(--accent)] text-sm font-medium cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    {isFa ? 'ساخت پوشه جدید' : 'Create a folder first'}
                  </button>
                ) : (
                  <div className="space-y-1 max-h-44 overflow-y-auto scroll-touch">
                    {projects.map((proj) => {
                      const isCurrent = contextMenu.chat.projectId === proj.id;
                      return (
                        <button
                          key={proj.id}
                          type="button"
                          onClick={() => {
                            onMoveChatToProject(contextMenu.chat.id, proj.id);
                            setExpandedProjects((prev) => ({ ...prev, [proj.id]: true }));
                            setContextMenu(null);
                          }}
                          className="w-full text-start flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-[var(--bg-elevated)]/70 active:bg-[var(--bg-elevated)] text-sm text-[var(--text-primary)] cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2.5 min-w-0">
                            <Folder className="w-4 h-4 shrink-0" style={{ color: proj.color }} />
                            <span className="truncate">{proj.name}</span>
                          </span>
                          {isCurrent && <Check className="w-4 h-4 text-[var(--accent)] shrink-0" />}
                        </button>
                      );
                    })}
                    {contextMenu.chat.projectId && (
                      <button
                        type="button"
                        onClick={() => {
                          onMoveChatToProject(contextMenu.chat.id, null);
                          setContextMenu(null);
                        }}
                        className="w-full text-start flex items-center gap-2.5 px-3 py-2.5 rounded-2xl bg-[var(--bg-elevated)]/70 text-sm text-[var(--text-secondary)] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                        {isFa ? 'خارج کردن از پوشه' : 'Remove from folder'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-2 space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setRenamingId(contextMenu.chat.id);
                    setRenameText(contextMenu.chat.title);
                    setContextMenu(null);
                  }}
                  className="w-full text-start flex items-center gap-2.5 px-3 py-3 rounded-2xl bg-[var(--bg-elevated)]/70 text-sm font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  <Pencil className="w-4 h-4 text-[var(--text-secondary)]" />
                  {isFa ? 'تغییر نام گفتگو' : 'Rename Chat'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteChat(contextMenu.chat.id);
                    setContextMenu(null);
                  }}
                  className="w-full text-start flex items-center gap-2.5 px-3 py-3 rounded-2xl bg-red-500/10 text-sm font-medium text-red-600 dark:text-red-400 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  {isFa ? 'حذف گفتگو' : 'Delete Chat'}
                </button>
                <button
                  type="button"
                  onClick={() => setContextMenu(null)}
                  className="w-full py-3 rounded-2xl border border-[var(--border-subtle)] text-sm font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  {isFa ? 'بستن' : 'Cancel'}
                </button>
              </div>
            </div>
          </div>

          {/* Desktop Right-Click Context Menu */}
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(e) => e.stopPropagation()}
            className="hidden sm:block fixed z-50 w-56 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-1.5 text-xs"
          >
            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              {isFa ? 'انتقال به پوشه / پروژه' : 'Move to Folder / Project'}
            </div>
            {projects.length === 0 ? (
              <button
                type="button"
                onClick={() => {
                  setContextMenu(null);
                  onCreateProject();
                }}
                className="w-full text-start flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--accent)] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {isFa ? 'ساخت پوشه جدید' : 'Create a folder first'}
              </button>
            ) : (
              <div className="max-h-40 overflow-y-auto space-y-0.5">
                {projects.map((proj) => {
                  const isCurrent = contextMenu.chat.projectId === proj.id;
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => {
                        onMoveChatToProject(contextMenu.chat.id, proj.id);
                        setExpandedProjects((prev) => ({ ...prev, [proj.id]: true }));
                        setContextMenu(null);
                      }}
                      className="w-full text-start flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: proj.color }} />
                        <span className="truncate">{proj.name}</span>
                      </span>
                      {isCurrent && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                    </button>
                  );
                })}
                {contextMenu.chat.projectId && (
                  <button
                    type="button"
                    onClick={() => {
                      onMoveChatToProject(contextMenu.chat.id, null);
                      setContextMenu(null);
                    }}
                    className="w-full text-start flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    {isFa ? 'خارج کردن از پوشه' : 'Remove from folder'}
                  </button>
                )}
              </div>
            )}

            <div className="my-1 border-t border-[var(--border-subtle)]" />

            <button
              type="button"
              onClick={() => {
                setRenamingId(contextMenu.chat.id);
                setRenameText(contextMenu.chat.title);
                setContextMenu(null);
              }}
              className="w-full text-start flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              {isFa ? 'تغییر نام' : 'Rename'}
            </button>
            <button
              type="button"
              onClick={() => {
                onDeleteChat(contextMenu.chat.id);
                setContextMenu(null);
              }}
              className="w-full text-start flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {isFa ? 'حذف گفتگو' : 'Delete'}
            </button>
          </div>
        </>
      )}
    </>
  );
};
