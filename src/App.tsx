import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import type {
  ChatMessage,
  ChatThread,
  ModelOption,
  ProjectItem,
  SharedProvidersConfig,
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
  updateChatThread,
} from './lib/firebase';
import { streamChatCompletion, triggerMemoryExtraction } from './lib/api';
import { DEFAULT_MODELS } from './lib/defaultModels';
import { AuthView } from './components/AuthView';
import { PendingApprovalView } from './components/PendingApprovalView';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { ProjectModal } from './components/ProjectModal';
import { SettingsModal } from './components/SettingsModal';
import { AdminPanel } from './components/AdminPanel';

function isAdminRoute(): boolean {
  return (
    window.location.hash === '#/admin' ||
    window.location.pathname.endsWith('/admin')
  );
}

export const App: React.FC = () => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileReady, setProfileReady] = useState(false);

  const [models, setModels] = useState<ModelOption[]>(DEFAULT_MODELS);
  const [selectedModelId, setSelectedModelId] = useState<string>(DEFAULT_MODELS[0].id);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [memories, setMemories] = useState<UserMemory[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [sharedProviders, setSharedProviders] =
    useState<SharedProvidersConfig>(EMPTY_SHARED_PROVIDERS);
  const [userAiSettings, setUserAiSettings] =
    useState<UserAiSettings>(EMPTY_USER_AI_SETTINGS);

  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [memoryToast, setMemoryToast] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [view, setView] = useState<'chat' | 'admin'>(() =>
    isAdminRoute() ? 'admin' : 'chat'
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [projectModalState, setProjectModalState] = useState<{
    open: boolean;
    editing: ProjectItem | null;
  }>({ open: false, editing: null });

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('hearth-theme');
    if (saved) return saved === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  // Apply dark mode class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('hearth-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Listen for hash route changes (#/admin)
  useEffect(() => {
    const onHash = () => setView(isAdminRoute() ? 'admin' : 'chat');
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

    return () => {
      unsubModels();
      unsubShared();
      unsubUserAi();
      unsubProjects();
      unsubChats();
      unsubMemories();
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

  const navigateTo = (target: 'chat' | 'admin') => {
    setView(target);
    window.location.hash = target === 'admin' ? '#/admin' : '';
  };

  const runAssistantStream = async (
    chatId: string,
    projectId: string | null,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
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
      accumulated = await streamChatCompletion({
        model: chosenModel,
        messages: history,
        profile,
        project: targetProject,
        memories,
        sharedProviders,
        userAiSettings,
        signal: controller.signal,
        onToken: (token) => {
          setStreamingText((prev) => prev + token);
        },
      });

      if (accumulated.trim()) {
        await addChatMessage(authUser.uid, chatId, {
          role: 'assistant',
          content: accumulated,
          modelId: chosenModel.id,
          modelLabel: chosenModel.friendlyName,
          createdAt: Date.now(),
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

  const handleSendMessage = async (content: string) => {
    if (!authUser || !profile || isStreaming) return;
    setChatError(null);

    let chatId = activeChatId;
    const projectId = effectiveProjectId;

    if (!chatId) {
      const title = content.length > 52 ? `${content.slice(0, 52).trim()}…` : content;
      chatId = await createChatThread(authUser.uid, {
        title,
        modelId: selectedModelId,
        projectId,
      });
      setActiveChatId(chatId);
    }

    const now = Date.now();
    await addChatMessage(authUser.uid, chatId, {
      role: 'user',
      content,
      createdAt: now,
    });

    await updateChatThread(authUser.uid, chatId, {
      lastMessagePreview: content.slice(0, 140),
      messageCount: messages.length + 1,
    });

    const history = [
      ...messages.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content },
    ];

    await runAssistantStream(chatId, projectId, history, content);
  };

  const handleRegenerate = async () => {
    if (!activeChatId || messages.length === 0 || isStreaming) return;
    const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;
    const actualIdx = messages.length - 1 - lastUserIdx;
    const historyUpToUser = messages
      .slice(0, actualIdx + 1)
      .map((m) => ({ role: m.role, content: m.content }));
    const lastUserText = messages[actualIdx].content;

    await runAssistantStream(activeChatId, effectiveProjectId, historyUpToUser, lastUserText);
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
            dailyLimit: 30,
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
      <AdminPanel
        currentAdmin={profile}
        users={allUsers}
        models={models}
        sharedProviders={sharedProviders}
        onBackToChat={() => navigateTo('chat')}
      />
    );
  }

  return (
    <div className="h-screen flex overflow-hidden bg-[var(--bg-canvas)]">
      <Sidebar
        profile={profile}
        chats={chats}
        projects={projects}
        activeChatId={activeChatId}
        activeProjectId={activeProjectId}
        pendingCount={pendingUsersCount}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onNewChat={(projId = null) => {
          setActiveChatId(null);
          setActiveProjectId(projId);
          setChatError(null);
        }}
        onSelectChat={(chatId) => {
          setActiveChatId(chatId);
          setChatError(null);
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
          if (activeChatId === chatId) setActiveChatId(null);
        }}
        onRenameChat={async (chatId, newTitle) => {
          await updateChatThread(authUser.uid, chatId, { title: newTitle });
        }}
        onCreateProject={() => setProjectModalState({ open: true, editing: null })}
        onEditProject={(proj) => setProjectModalState({ open: true, editing: proj })}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenAdmin={() => navigateTo('admin')}
        onSignOut={() => signOutUser()}
      />

      <ChatView
        profile={profile}
        models={visibleModels}
        selectedModelId={selectedModelId}
        onSelectModel={setSelectedModelId}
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
        onOpenSettings={() => setSettingsOpen(true)}
        onEditProject={(proj) => setProjectModalState({ open: true, editing: proj })}
        onSendMessage={handleSendMessage}
        onStopStreaming={handleStopStreaming}
        onRegenerate={handleRegenerate}
      />

      {projectModalState.open && (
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
      )}

      {settingsOpen && (
        <SettingsModal
          profile={profile}
          memories={memories}
          userAiSettings={userAiSettings}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
};

export default App;
