import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import type {
  ChatAttachment,
  ChatMessage,
  ChatThread,
  ModelOption,
  ProjectItem,
  SharedProvidersConfig,
  ThinkingEffort,
  UsageLogEntry,
  UserAiSettings,
  UserMemory,
  UserProfile,
} from './types';
import {
  addChatMessage,
  createChatThread,
  deleteChatThread,
  deleteProject,
  EMPTY_SHARED_PROVIDERS,
  EMPTY_USER_AI_SETTINGS,
  ensureUserProfileExists,
  recordUsageLog,
  saveProject,
  signOutUser,
  subscribeAllUsers,
  subscribeAuth,
  subscribeChats,
  subscribeMemories,
  subscribeMessages,
  subscribeModelsConfig,
  subscribeProjects,
  subscribeSharedProviders,
  subscribeUserAiSettings,
  subscribeUserProfile,
  subscribeUserUsageLogs,
  updateChatThread,
} from './lib/firebase';
import { streamChatCompletion, triggerMemoryExtraction } from './lib/api';
import { saveMediaToVault } from './lib/mediaVault';
import { DEFAULT_MODELS } from './lib/defaultModels';
import {
  BUILTIN_SKILLS,
  loadCustomSkills,
  saveCustomSkills,
  type HearthSkill,
} from './lib/skills';
import { AuthView } from './components/AuthView';
import { PendingApprovalView } from './components/PendingApprovalView';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';

// Lazy-load secondary views & heavy modals so initial mobile/web load is ~2x faster!
const ProjectModal = lazy(() =>
  import('./components/ProjectModal').then((m) => ({ default: m.ProjectModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const AdminPanel = lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const UsageReportView = lazy(() =>
  import('./components/UsageReportView').then((m) => ({ default: m.UsageReportView }))
);
const CoworkView = lazy(() =>
  import('./components/CoworkView').then((m) => ({ default: m.CoworkView }))
);
const ProjectWorkspaceView = lazy(() =>
  import('./components/ProjectWorkspaceView').then((m) => ({ default: m.ProjectWorkspaceView }))
);
const GuideView = lazy(() =>
  import('./components/GuideView').then((m) => ({ default: m.GuideView }))
);

const LazyFallback = (
  <div className="min-h-[100dvh] flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
    <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
  </div>
);

interface ParsedRoute {
  view: 'chat' | 'admin' | 'usage' | 'cowork' | 'guide';
  chatId: string | null;
  projectId: string | null;
}

function parseHashRoute(): ParsedRoute {
  const hash = (window.location.hash || '').replace(/^#/, '');
  if (hash === '/admin' || window.location.pathname.endsWith('/admin')) {
    return { view: 'admin', chatId: null, projectId: null };
  }
  if (hash === '/usage') {
    return { view: 'usage', chatId: null, projectId: null };
  }
  if (hash === '/cowork') {
    return { view: 'cowork', chatId: null, projectId: null };
  }
  if (hash === '/guide') {
    return { view: 'guide', chatId: null, projectId: null };
  }
  if (hash.startsWith('/chat/')) {
    const id = decodeURIComponent(hash.slice('/chat/'.length).split('?')[0] || '');
    return { view: 'chat', chatId: id || null, projectId: null };
  }
  if (hash.startsWith('/project/')) {
    const id = decodeURIComponent(hash.slice('/project/'.length).split('?')[0] || '');
    return { view: 'chat', chatId: null, projectId: id || null };
  }
  return { view: 'chat', chatId: null, projectId: null };
}

function pushHashRoute(hashPath: string): void {
  const normalized = hashPath.startsWith('#') ? hashPath : `#${hashPath}`;
  if (window.location.hash !== normalized) {
    window.location.hash = normalized;
  }
}

export const App: React.FC = () => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileReady, setProfileReady] = useState(false);

  const [models, setModels] = useState<ModelOption[]>(DEFAULT_MODELS);
  const [selectedModelId, setSelectedModelId] = useState<string>(DEFAULT_MODELS[0].id);
  const [thinkingEffort, setThinkingEffort] = useState<ThinkingEffort>(() => {
    const saved = localStorage.getItem('hearth-thinking');
    return saved === 'low' || saved === 'high' ? saved : 'medium';
  });
  const [webSearchMode, setWebSearchMode] = useState<'auto' | 'on' | 'off'>('auto');
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [chats, setChats] = useState<ChatThread[]>([]);
  const initialRoute = useMemo(() => parseHashRoute(), []);
  const [memories, setMemories] = useState<UserMemory[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLogEntry[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [sharedProviders, setSharedProviders] =
    useState<SharedProvidersConfig>(EMPTY_SHARED_PROVIDERS);
  const [userAiSettings, setUserAiSettings] =
    useState<UserAiSettings>(EMPTY_USER_AI_SETTINGS);

  const [activeChatId, setActiveChatId] = useState<string | null>(initialRoute.chatId);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(initialRoute.projectId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [memoryToast, setMemoryToast] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [view, setView] = useState<'chat' | 'admin' | 'usage' | 'cowork' | 'guide'>(initialRoute.view);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [customSkills, setCustomSkills] = useState<HearthSkill[]>([]);
  const [activeSkillId, setActiveSkillId] = useState<string | null>(null);

  const allSkills = useMemo(
    () => [...BUILTIN_SKILLS, ...customSkills],
    [customSkills]
  );
  const activeSkill = useMemo(
    () => allSkills.find((s) => s.id === activeSkillId) || null,
    [allSkills, activeSkillId]
  );

  useEffect(() => {
    if (!authUser) {
      setCustomSkills([]);
      setActiveSkillId(null);
      return;
    }
    setCustomSkills(loadCustomSkills(authUser.uid));
  }, [authUser]);

  const handleSaveCustomSkill = (skill: HearthSkill) => {
    if (!authUser) return;
    setCustomSkills((prev) => {
      const exists = prev.some((s) => s.id === skill.id);
      const next = exists ? prev.map((s) => (s.id === skill.id ? skill : s)) : [...prev, skill];
      saveCustomSkills(authUser.uid, next);
      return next;
    });
  };

  const handleDeleteCustomSkill = (skillId: string) => {
    if (!authUser) return;
    setCustomSkills((prev) => {
      const next = prev.filter((s) => s.id !== skillId);
      saveCustomSkills(authUser.uid, next);
      return next;
    });
    if (activeSkillId === skillId) setActiveSkillId(null);
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'memory' | 'models' | 'general'>('memory');
  const [projectModalState, setProjectModalState] = useState<{
    open: boolean;
    editing: ProjectItem | null;
  }>({ open: false, editing: null });

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('hearth-theme');
    if (saved) return saved === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  // Apply dark mode class + keep mobile PWA status bar & root canvas seamlessly matched (zero top blur/scrim!)
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('hearth-theme', darkMode ? 'dark' : 'light');
    const bg = darkMode ? '#161618' : '#faf9f6';
    document.documentElement.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;
    const meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', bg);
  }, [darkMode]);

  // Listen for browser Back/Forward hash route changes (#/, #/chat/:id, #/project/:id, #/usage, #/admin)
  useEffect(() => {
    const onHash = () => {
      const next = parseHashRoute();
      setView(next.view);
      if (next.view === 'chat') {
        setActiveChatId(next.chatId);
        if (next.projectId !== null || next.chatId === null) {
          setActiveProjectId(next.projectId);
        }
        setChatError(null);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // 1. Subscribe to Firebase Auth
  useEffect(() => {
    return subscribeAuth((user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setProfileReady(true);
        setActiveChatId(null);
        setMessages([]);
      }
    });
  }, []);

  // 2. Subscribe to `users/{uid}` profile (live approval gate!)
  useEffect(() => {
    if (!authUser) return;
    setProfileReady(false);
    ensureUserProfileExists(authUser).catch(() => {});
    return subscribeUserProfile(authUser.uid, (p) => {
      setProfile(p);
      setProfileReady(true);
    });
  }, [authUser]);

  // 3. Subscribe to approved-user data ONLY when status === 'approved'
  const isApproved = profile?.status === 'approved';
  const isAdmin = isApproved && profile?.role === 'admin';

  useEffect(() => {
    if (!authUser || !isApproved) return;
    const unsubModels = subscribeModelsConfig(setModels);
    const unsubShared = subscribeSharedProviders(setSharedProviders);
    const unsubUserAi = subscribeUserAiSettings(authUser.uid, setUserAiSettings);
    const unsubProjects = subscribeProjects(authUser.uid, setProjects);
    const unsubChats = subscribeChats(authUser.uid, setChats);
    const unsubMemories = subscribeMemories(authUser.uid, setMemories);
    const unsubUsage = subscribeUserUsageLogs(authUser.uid, setUsageLogs);

    return () => {
      unsubModels();
      unsubShared();
      unsubUserAi();
      unsubProjects();
      unsubChats();
      unsubMemories();
      unsubUsage();
    };
  }, [authUser, isApproved]);

  // 4. Subscribe to all users ONLY for admins
  useEffect(() => {
    if (!isAdmin) {
      setAllUsers([]);
      return;
    }
    return subscribeAllUsers(setAllUsers);
  }, [isAdmin]);

  // 5. Subscribe to active chat messages
  useEffect(() => {
    if (!authUser || !isApproved || !activeChatId) {
      setMessages([]);
      return;
    }
    return subscribeMessages(authUser.uid, activeChatId, setMessages);
  }, [authUser, isApproved, activeChatId]);

  const visibleModels = useMemo(() => {
    const enabledShared = models.filter((m) => m.enabled);
    const base = enabledShared.length > 0 ? enabledShared : models;
    return [...base, ...userAiSettings.personalModels];
  }, [models, userAiSettings.personalModels]);

  useEffect(() => {
    if (!visibleModels.some((m) => m.id === selectedModelId) && visibleModels[0]) {
      setSelectedModelId(visibleModels[0].id);
    }
  }, [visibleModels, selectedModelId]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || null,
    [chats, activeChatId]
  );

  const effectiveProjectId = activeChat?.projectId ?? activeProjectId;
  const activeProject = useMemo(
    () => projects.find((p) => p.id === effectiveProjectId) || null,
    [projects, effectiveProjectId]
  );

  const pendingUsersCount = useMemo(
    () => allUsers.filter((u) => u.status === 'pending').length,
    [allUsers]
  );

  const navigateTo = (target: 'chat' | 'admin' | 'usage' | 'cowork' | 'guide') => {
    setView(target);
    if (target === 'admin') pushHashRoute('/admin');
    else if (target === 'usage') pushHashRoute('/usage');
    else if (target === 'cowork') pushHashRoute('/cowork');
    else if (target === 'guide') pushHashRoute('/guide');
    else if (activeChatId) pushHashRoute(`/chat/${encodeURIComponent(activeChatId)}`);
    else if (activeProjectId) pushHashRoute(`/project/${encodeURIComponent(activeProjectId)}`);
    else pushHashRoute('/');
  };

  const goHome = () => {
    setView('chat');
    setActiveChatId(null);
    setActiveProjectId(null);
    setChatError(null);
    pushHashRoute('/');
  };

  const openSettingsTab = (tab: 'memory' | 'models' | 'general' = 'memory') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  };

  const runAssistantStream = async (
    chatId: string,
    projectId: string | null,
    history: Array<{ role: 'user' | 'assistant'; content: string; attachments?: ChatAttachment[] }>,
    latestUserPrompt: string
  ) => {
    if (!authUser || !profile) return;
    const chosenModel =
      visibleModels.find((m) => m.id === selectedModelId) || visibleModels[0];

    setChatError(null);
    setIsStreaming(true);
    setStreamingText('');

    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    try {
      const targetProject = projectId ? projects.find((p) => p.id === projectId) || null : null;
      const result = await streamChatCompletion({
        model: chosenModel,
        messages: history,
        thinkingEffort,
        enableWebSearch: webSearchMode === 'on',
        webSearchMode,
        profile,
        project: targetProject,
        memories,
        activeSkillInstructions: activeSkill?.instructions,
        sharedProviders,
        userAiSettings,
        signal: controller.signal,
        onToken: (token) => {
          accumulated += token;
          setStreamingText((prev) => prev + token);
        },
      });
      accumulated = result.text;

      if (accumulated.trim()) {
        const baseModelLabel =
          chosenModel.provider === 'auto' && result.routedModelId
            ? `Auto → ${result.routedModelId}`
            : result.routedModelId && result.routedModelId !== chosenModel.modelId
              ? `${chosenModel.friendlyName} → ${result.routedModelId}`
              : chosenModel.friendlyName;
        const displayModelLabel =
          result.webSearched || webSearchMode === 'on'
            ? `${baseModelLabel} · Web`
            : baseModelLabel;

        await addChatMessage(authUser.uid, chatId, {
          role: 'assistant',
          content: accumulated,
          usage: result.usage,
          modelId: result.routedModelId || chosenModel.id,
          modelLabel: displayModelLabel,
          createdAt: Date.now(),
        });

        await recordUsageLog(authUser.uid, {
          modelId: result.routedModelId || chosenModel.modelId,
          modelLabel: displayModelLabel,
          provider: result.routedProvider || chosenModel.provider,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          totalTokens: result.usage.totalTokens,
          usedPersonalKey: Boolean(result.usage.usedPersonalKey),
        });

        await updateChatThread(authUser.uid, chatId, {
          lastMessagePreview: accumulated.slice(0, 140),
          messageCount: history.length + 1,
          modelId: chosenModel.id,
        });

        // Fire-and-forget persistent memory extraction (runs client-side on Spark!)
        if (profile.memoryEnabled) {
          triggerMemoryExtraction({
            uid: authUser.uid,
            userMessage: latestUserPrompt,
            assistantMessage: accumulated,
            existingMemories: memories,
            sharedProviders,
            userAiSettings,
          }).then((added) => {
            if (added.length > 0) {
              setMemoryToast(`Remembered: "${added[0].content}"`);
              setTimeout(() => setMemoryToast(null), 5000);
            }
          });
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setChatError(
          err instanceof Error ? err.message : 'Something went wrong while generating a reply.'
        );
      } else if (accumulated.trim()) {
        await addChatMessage(authUser.uid, chatId, {
          role: 'assistant',
          content: accumulated,
          modelId: chosenModel.id,
          modelLabel: chosenModel.friendlyName,
          createdAt: Date.now(),
        });
      }
    } finally {
      setIsStreaming(false);
      setStreamingText('');
      abortRef.current = null;
    }
  };

  const handleSendMessage = async (content: string, attachments: ChatAttachment[] = []) => {
    if (!authUser || !profile || isStreaming) return;
    setChatError(null);

    const displayText =
      content.trim() ||
      (attachments.length > 0
        ? attachments.map((a) => `[${a.kind === 'image' ? 'Image' : 'File'}: ${a.name}]`).join(' ')
        : '');
    if (!displayText && attachments.length === 0) return;

    let chatId = activeChatId;
    const projectId = effectiveProjectId;

    if (!chatId) {
      const title =
        displayText.length > 52 ? `${displayText.slice(0, 52).trim()}…` : displayText;
      chatId = await createChatThread(authUser.uid, {
        title,
        modelId: selectedModelId,
        projectId,
      });
      setActiveChatId(chatId);
      pushHashRoute(`/chat/${encodeURIComponent(chatId)}`);
    }

    // Fire local vault save + Firestore user message & thread metadata in parallel
    // while immediately starting the AI stream (saves 500-800ms of serial latency per turn!)
    const now = Date.now();
    const bgWrites: Array<Promise<unknown>> = [
      addChatMessage(authUser.uid, chatId, {
        role: 'user',
        content: content.trim(),
        attachments: attachments.length > 0 ? attachments : undefined,
        createdAt: now,
      }),
      updateChatThread(authUser.uid, chatId, {
        lastMessagePreview: displayText.slice(0, 140),
        messageCount: messages.length + 1,
      }),
    ];
    if (attachments.length > 0) {
      for (const att of attachments) {
        if (att.kind === 'image' && att.dataUrl) {
          bgWrites.push(saveMediaToVault(att.id, att.dataUrl));
        }
      }
    }
    const writesPromise = Promise.allSettled(bgWrites);

    const history = [
      ...messages.map((m) => ({
        role: m.role,
        content: m.content,
        attachments: m.attachments,
      })),
      { role: 'user' as const, content: content.trim(), attachments },
    ];

    await runAssistantStream(chatId, projectId, history, displayText);
    await writesPromise;
  };

  const handleRegenerate = async () => {
    if (!activeChatId || messages.length === 0 || isStreaming) return;
    const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;
    const actualIdx = messages.length - 1 - lastUserIdx;
    const historyUpToUser = messages
      .slice(0, actualIdx + 1)
      .map((m) => ({ role: m.role, content: m.content, attachments: m.attachments }));
    const lastUserText = messages[actualIdx].content;

    await runAssistantStream(activeChatId, effectiveProjectId, historyUpToUser, lastUserText);
  };

  const handleEditMessage = async (messageIndex: number, newContent: string) => {
    if (!authUser || !profile || !activeChatId || isStreaming) return;
    const targetMsg = messages[messageIndex];
    if (!targetMsg || targetMsg.role !== 'user') return;

    const historyUpToEdited = [
      ...messages.slice(0, messageIndex).map((m) => ({
        role: m.role,
        content: m.content,
        attachments: m.attachments,
      })),
      { role: 'user' as const, content: newContent, attachments: targetMsg.attachments },
    ];

    await addChatMessage(authUser.uid, activeChatId, {
      role: 'user',
      content: newContent,
      attachments: targetMsg.attachments,
      createdAt: Date.now(),
    });

    await runAssistantStream(activeChatId, effectiveProjectId, historyUpToEdited, newContent);
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
  };

  // Loading state
  if (!authReady || (authUser && !profileReady)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
      </div>
    );
  }

  // Unauthenticated -> AuthView
  if (!authUser) {
    return <AuthView />;
  }

  // Pending / Suspended Gate -> block all chat & database UI
  if (!profile || profile.status !== 'approved') {
    return (
      <PendingApprovalView
        profile={
          profile || {
            uid: authUser.uid,
            email: authUser.email || '',
            displayName: authUser.displayName || 'Family Member',
            role: 'user',
            status: 'pending',
            dailyLimit: 300,
            dailyUsage: { date: new Date().toISOString().slice(0, 10), count: 0 },
            memoryEnabled: true,
            createdAtMs: Date.now(),
            lastLoginAtMs: Date.now(),
          }
        }
      />
    );
  }

  // Protected Admin View (`/admin` or `#/admin`, strictly gated to `role === 'admin'`)
  if (view === 'admin' && isAdmin) {
    return (
      <Suspense fallback={LazyFallback}>
        <AdminPanel
          currentAdmin={profile}
          users={allUsers}
          models={models}
          sharedProviders={sharedProviders}
          onBackToChat={() => window.history.length > 1 ? window.history.back() : navigateTo('chat')}
        />
      </Suspense>
    );
  }

  // Token Usage Report View (`#/usage`)
  if (view === 'usage') {
    return (
      <Suspense fallback={LazyFallback}>
        <UsageReportView
          profile={profile}
          userLogs={usageLogs}
          allUsers={allUsers}
          onBack={() => window.history.length > 1 ? window.history.back() : navigateTo('chat')}
        />
      </Suspense>
    );
  }

  // Hearth Cowork Mode (`#/cowork`) — Autonomous Multi-Step Agentic Workspace
  if (view === 'cowork') {
    return (
      <Suspense fallback={LazyFallback}>
        <CoworkView
          profile={profile}
          models={visibleModels}
          selectedModelId={selectedModelId}
          onSelectModel={setSelectedModelId}
          thinkingEffort={thinkingEffort}
          onSelectThinkingEffort={(eff) => {
            setThinkingEffort(eff);
            localStorage.setItem('hearth-thinking', eff);
          }}
          memories={memories}
          sharedProviders={sharedProviders}
          userAiSettings={userAiSettings}
          onSwitchToChat={() => navigateTo('chat')}
          onGoHome={goHome}
        />
      </Suspense>
    );
  }

  // Bilingual Guide & Help View (`#/guide`)
  if (view === 'guide') {
    return (
      <Suspense fallback={LazyFallback}>
        <GuideView
          onGoHome={goHome}
          onOpenSettingsTab={(tab) => openSettingsTab(tab)}
          onOpenCowork={() => navigateTo('cowork')}
        />
        {settingsOpen && (
          <SettingsModal
            profile={profile}
            memories={memories}
            userAiSettings={userAiSettings}
            darkMode={darkMode}
            initialTab={settingsInitialTab}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </Suspense>
    );
  }

  return (
    <div className="fixed inset-0 flex overflow-hidden bg-[var(--bg-canvas)]">
      <Sidebar
        profile={profile}
        chats={chats}
        projects={projects}
        usageLogs={usageLogs}
        activeChatId={activeChatId}
        activeProjectId={activeProjectId}
        pendingCount={pendingUsersCount}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onNewChat={(projId = null) => {
          setActiveChatId(null);
          setActiveProjectId(projId);
          setChatError(null);
          pushHashRoute(projId ? `/project/${encodeURIComponent(projId)}` : '/');
        }}
        onSelectChat={(chatId) => {
          setActiveChatId(chatId);
          setChatError(null);
          pushHashRoute(`/chat/${encodeURIComponent(chatId)}`);
          const found = chats.find((c) => c.id === chatId);
          if (found) {
            setActiveProjectId(found.projectId);
            if (visibleModels.some((m) => m.id === found.modelId)) {
              setSelectedModelId(found.modelId);
            }
          }
        }}
        onDeleteChat={async (chatId) => {
          await deleteChatThread(authUser.uid, chatId);
          if (activeChatId === chatId) {
            setActiveChatId(null);
            pushHashRoute('/');
          }
        }}
        onRenameChat={async (chatId, newTitle) => {
          await updateChatThread(authUser.uid, chatId, { title: newTitle });
        }}
        onMoveChatToProject={async (chatId, projectId) => {
          await updateChatThread(authUser.uid, chatId, { projectId });
          if (activeChatId === chatId) {
            setActiveProjectId(projectId);
          }
        }}
        onCreateProject={() => setProjectModalState({ open: true, editing: null })}
        onEditProject={(proj) => setProjectModalState({ open: true, editing: proj })}
        onGoHome={goHome}
        onOpenCowork={() => navigateTo('cowork')}
        onOpenGuide={() => navigateTo('guide')}
        onOpenUsage={() => navigateTo('usage')}
        onOpenSettings={() => openSettingsTab('memory')}
        onOpenAdmin={() => navigateTo('admin')}
        onSignOut={() => signOutUser()}
      />

      {activeProject && !activeChatId ? (
        <Suspense fallback={LazyFallback}>
          <ProjectWorkspaceView
            project={activeProject}
            projectChats={chats.filter((c) => c.projectId === activeProject.id)}
            otherChats={chats.filter((c) => c.projectId !== activeProject.id)}
            models={visibleModels}
            selectedModelId={selectedModelId}
            onSelectModel={setSelectedModelId}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            onSelectChat={(chatId) => {
              setActiveChatId(chatId);
              setChatError(null);
              pushHashRoute(`/chat/${encodeURIComponent(chatId)}`);
            }}
            onDeleteChat={async (chatId) => {
              await deleteChatThread(authUser.uid, chatId);
            }}
            onMoveChatToProject={async (chatId, projectId) => {
              await updateChatThread(authUser.uid, chatId, { projectId });
            }}
            onStartChatInProject={(promptText) => handleSendMessage(promptText, [])}
            onUpdateProject={async (updated) => {
              await saveProject(authUser.uid, {
                id: updated.id,
                name: updated.name,
                description: updated.description,
                color: updated.color,
                type: updated.type,
                systemInstructions: updated.systemInstructions,
                contextFiles: updated.contextFiles,
              });
            }}
            onOpenProjectModal={(proj) => setProjectModalState({ open: true, editing: proj })}
          />
        </Suspense>
      ) : (
        <ChatView
          profile={profile}
          models={visibleModels}
          selectedModelId={selectedModelId}
          onSelectModel={setSelectedModelId}
          thinkingEffort={thinkingEffort}
          onSelectThinkingEffort={(eff) => {
            setThinkingEffort(eff);
            localStorage.setItem('hearth-thinking', eff);
          }}
          webSearchMode={webSearchMode}
          onCycleWebSearchMode={() =>
            setWebSearchMode((m) => (m === 'auto' ? 'on' : m === 'on' ? 'off' : 'auto'))
          }
          onOpenCowork={() => navigateTo('cowork')}
          activeProject={activeProject}
          messages={messages}
          streamingText={streamingText}
          isStreaming={isStreaming}
          error={chatError}
          memoryToast={memoryToast}
          memoryCount={memories.length}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onNewChat={goHome}
          onOpenGuide={() => navigateTo('guide')}
          onOpenSettings={() => openSettingsTab('memory')}
          onEditProject={(proj) => setProjectModalState({ open: true, editing: proj })}
          onSendMessage={handleSendMessage}
          onEditMessage={handleEditMessage}
          onStopStreaming={handleStopStreaming}
          onRegenerate={handleRegenerate}
          skills={allSkills}
          activeSkillId={activeSkillId}
          onSelectSkill={setActiveSkillId}
          onSaveCustomSkill={handleSaveCustomSkill}
          onDeleteCustomSkill={handleDeleteCustomSkill}
        />
      )}

      {projectModalState.open && (
        <Suspense fallback={null}>
          <ProjectModal
            project={projectModalState.editing}
            onClose={() => setProjectModalState({ open: false, editing: null })}
            onSave={async (data) => {
              const id = await saveProject(authUser.uid, data);
              if (!data.id) {
                setActiveChatId(null);
                setActiveProjectId(id);
              }
            }}
            onDelete={async (projectId) => {
              await deleteProject(authUser.uid, projectId);
              if (activeProjectId === projectId) setActiveProjectId(null);
            }}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            profile={profile}
            memories={memories}
            userAiSettings={userAiSettings}
            darkMode={darkMode}
            initialTab={settingsInitialTab}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onClose={() => setSettingsOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

export default App;
