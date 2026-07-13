import type { MouseEvent } from 'react';
import { Plus, Settings, Trash2, X } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useChatStore } from '../stores/chatStore';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

export default function Sidebar({ open, onClose }: SidebarProps) {
  const conversations = useChatStore((state) => state.conversations);
  const activeId = useChatStore((state) => state.activeId);
  const createConversation = useChatStore((state) => state.createConversation);
  const deleteConversation = useChatStore((state) => state.deleteConversation);
  const setActiveId = useChatStore((state) => state.setActiveId);
  const navigate = useNavigate();
  const { id: urlId } = useParams();

  const handleNewChat = async () => {
    const newId = await createConversation('新对话');
    navigate(`/chat/${newId}`);
    onClose();
  };

  const handleSelectChat = (id: string) => {
    setActiveId(id);
    navigate(`/chat/${id}`);
    onClose();
  };

  const handleDelete = async (event: MouseEvent, id: string) => {
    event.stopPropagation();
    await deleteConversation(id);
    if (activeId === id) navigate('/');
  };

  const handleGotoSettings = () => {
    navigate('/settings');
    onClose();
  };

  return (
    <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="对话导航">
      <div className="sidebar-header">
        <button className="new-chat-btn" type="button" onClick={() => void handleNewChat()}>
          <Plus size={17} aria-hidden="true" />
          新建对话
        </button>
        <button className="sidebar-close-btn" type="button" onClick={onClose} aria-label="关闭导航">
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="conversation-list">
        {conversations.map((conversation) => {
          const isActive = urlId === conversation.id || activeId === conversation.id;
          return (
            <div
              key={conversation.id}
              className={`conversation-item ${isActive ? 'active' : ''}`}
              onClick={() => handleSelectChat(conversation.id)}
            >
              <div className="conv-title">{conversation.title}</div>
              <button
                className="delete-btn"
                type="button"
                onClick={(event) => void handleDelete(event, conversation.id)}
                aria-label={`删除对话 ${conversation.title}`}
                title="删除会话"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>

      <div className="sidebar-footer">
        <button className="settings-btn" type="button" onClick={handleGotoSettings}>
          <Settings size={17} aria-hidden="true" />
          系统设置
        </button>
      </div>
    </aside>
  );
}
