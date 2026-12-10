import { useEffect, useMemo, useRef, useState } from 'react'
import { Heart, ImagePlus, MessageCircle, MoreHorizontal, Pencil, Send, Share2, ThumbsUp, Trash2, X } from 'lucide-react'
import Avatar from './Avatar'
import { api, formatDate, jsonBody } from './api'

function PhotoGrid({ images, onImageClick, onDoubleClick }) {
  const visible = images.slice(0, 4)
  return <div className={`photo-grid photo-count-${Math.min(images.length, 4)}`}>
    {visible.map((image, index) => <div className="post-photo" key={image.id}>
      {image.mimeType === 'video/mp4' ? <video src={image.imagePath} controls preload="metadata" aria-label={image.originalName || 'Post video'} onDoubleClick={onDoubleClick} /> : <button type="button" className="post-photo-image" aria-label="View post photo" onClick={() => onImageClick(images, index)} onDoubleClick={onDoubleClick}><img src={image.imagePath} alt={image.originalName || 'Post image'} loading="lazy" /></button>}
      {index === 3 && images.length > 4 && <span className="more-photos">+{images.length - 4}</span>}
    </div>)}
  </div>
}

function ImageViewer({ gallery, index, onClose }) {
  const [active, setActive] = useState(index)
  useEffect(() => setActive(index), [index])
  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowRight') setActive((current) => (current + 1) % gallery.length)
      if (event.key === 'ArrowLeft') setActive((current) => (current - 1 + gallery.length) % gallery.length)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [gallery.length, onClose])
  if (!gallery.length) return null
  return <div className="lightbox" role="dialog" aria-modal="true" aria-label="Image viewer" onClick={onClose}>
    <button className="icon-button lightbox-close" type="button" aria-label="Close image viewer" onClick={onClose}><X /></button>
    {gallery.length > 1 && <button className="lightbox-arrow previous" type="button" onClick={(event) => { event.stopPropagation(); setActive((active - 1 + gallery.length) % gallery.length) }}>‹</button>}
    {gallery[active]?.mimeType === 'video/mp4' ? <video src={gallery[active]?.imagePath} controls autoPlay onClick={(event) => event.stopPropagation()} /> : <img src={gallery[active]?.imagePath} alt={gallery[active]?.originalName || 'Post image'} onClick={(event) => event.stopPropagation()} />}
    {gallery.length > 1 && <button className="lightbox-arrow next" type="button" onClick={(event) => { event.stopPropagation(); setActive((active + 1) % gallery.length) }}>›</button>}
    <span className="lightbox-count">{active + 1} / {gallery.length}</span>
  </div>
}

function StoriesTray({ user, toast }) {
  const [stories, setStories] = useState([])
  const [viewer, setViewer] = useState(null)
  const [uploading, setUploading] = useState(false)
  useEffect(() => {
    api('/api/stories').then((data) => setStories(data.stories)).catch((error) => toast(error.message, 'error'))
  }, [toast])
  const groups = [...stories.reduce((map, story) => {
    if (!map.has(story.userId)) map.set(story.userId, { userId: story.userId, username: story.username, avatarPath: story.avatarPath, stories: [] })
    map.get(story.userId).stories.push(story)
    return map
  }, new Map()).values()]

  async function addStory(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const form = new FormData()
    form.append('media', file)
    setUploading(true)
    try {
      const data = await api('/api/stories', { method: 'POST', body: form })
      setStories((current) => [data.story, ...current])
      toast('Your story is live for 24 hours.')
    } catch (error) { toast(error.message, 'error') }
    finally { setUploading(false) }
  }
  async function openGroup(groupIndex, storyIndex = 0) {
    setViewer({ groups, groupIndex, storyIndex })
    const story = groups[groupIndex]?.stories[storyIndex]
    if (!story || Number(story.userId) === Number(user.id)) return
    try {
      await api(`/api/stories/${story.id}/view`, { method: 'POST', body: jsonBody({}) })
      setStories((current) => current.map((item) => item.id === story.id ? { ...item, isViewed: true } : item))
    } catch (error) { toast(error.message, 'error') }
  }
  function advanceStory(direction) {
    if (!viewer) return
    const currentGroup = viewer.groups[viewer.groupIndex]
    const nextStoryIndex = viewer.storyIndex + direction
    if (nextStoryIndex >= 0 && nextStoryIndex < currentGroup.stories.length) {
      void openGroup(viewer.groupIndex, nextStoryIndex)
      return
    }
    const nextGroupIndex = viewer.groupIndex + direction
    if (nextGroupIndex >= 0 && nextGroupIndex < viewer.groups.length) {
      const nextStories = viewer.groups[nextGroupIndex].stories
      void openGroup(nextGroupIndex, direction > 0 ? 0 : nextStories.length - 1)
      return
    }
    setViewer(null)
  }
  const activeStory = viewer?.groups[viewer.groupIndex]?.stories[viewer.storyIndex]
  return <>
    <section className="stories-tray panel" aria-label="Stories">
      {!user.demoMode && <label className={`story-add ${uploading ? 'is-uploading' : ''}`}><span className="story-avatar-wrap"><Avatar name={user.username} src={user.avatarPath} /></span><span>{uploading ? 'Uploading…' : 'Add story'}</span><input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" disabled={uploading} onChange={addStory} /></label>}
      {groups.map((group, index) => <button className={`story-person ${group.stories.every((story) => story.isViewed) ? 'story-viewed' : ''}`} type="button" key={group.userId} onClick={() => openGroup(index)}><span className="story-avatar-wrap"><Avatar name={group.username} src={group.avatarPath} /></span><span>{Number(group.userId) === Number(user.id) ? 'Your story' : group.username.split(' ')[0]}</span></button>)}
      {!groups.length && <span className="stories-empty">{user.demoMode ? 'Stories are available in employee accounts.' : 'Share a moment with your team.'}</span>}
    </section>
    {activeStory && <div className="story-viewer" role="dialog" aria-modal="true" aria-label={`${activeStory.username}'s story`} onClick={() => setViewer(null)}>
      <div className="story-viewer-card" onClick={(event) => event.stopPropagation()}>
        <div className="story-viewer-header"><Avatar name={activeStory.username} src={activeStory.avatarPath} size="sm" /><strong>{activeStory.username}</strong><span>{formatDate(activeStory.createdAt)}</span><button type="button" aria-label="Close story" onClick={() => setViewer(null)}><X size={18} /></button></div>
        <div className="story-viewer-media">{activeStory.mediaType === 'video/mp4' ? <video src={activeStory.mediaPath} controls autoPlay /> : <img src={activeStory.mediaPath} alt={`${activeStory.username}'s story`} />}</div>
        <button className="story-nav story-prev" type="button" aria-label="Previous story" onClick={() => advanceStory(-1)}>‹</button><button className="story-nav story-next" type="button" aria-label="Next story" onClick={() => advanceStory(1)}>›</button>
      </div>
    </div>}
  </>
}

function PostComposer({ user, onCreated, toast }) {
  const [body, setBody] = useState('')
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const previews = useMemo(() => files.map((file) => ({ file, src: URL.createObjectURL(file) })), [files])
  useEffect(() => () => previews.forEach((preview) => URL.revokeObjectURL(preview.src)), [previews])

  function chooseFiles(event) {
    const selected = [...event.target.files].slice(0, 6)
    if (event.target.files.length > 6) toast('A post can include up to 6 images.', 'error')
    setFiles((current) => [...current, ...selected].slice(0, 6))
    event.target.value = ''
  }
  async function submit(event) {
    event.preventDefault()
    if (!body.trim() && !files.length) return
    setBusy(true)
    try {
      const request = user.demoMode
        ? { method: 'POST', body: jsonBody({ body }) }
        : { method: 'POST', body: (() => { const form = new FormData(); form.append('body', body); files.forEach((file) => form.append('images', file)); return form })() }
      const data = await api('/api/posts', request)
      onCreated(data.post)
      setBody('')
      setFiles([])
      toast('Your post is live.')
    } catch (error) { toast(error.message, 'error') }
    finally { setBusy(false) }
  }

  return <form className="composer panel" onSubmit={submit}>
    <div className="composer-top"><Avatar name={user.username} src={user.avatarPath} /><textarea aria-label="Write a post" value={body} onChange={(event) => setBody(event.target.value)} maxLength={5000} placeholder={`Share an update with your team, ${user.username.split(' ')[0]}…`} rows="2" /></div>
    {!user.demoMode && previews.length > 0 && <div className="composer-previews">{previews.map((preview, index) => <div className="preview-tile" key={`${preview.file.name}-${index}`}>{preview.file.type === 'video/mp4' ? <video src={preview.src} controls muted /> : <img src={preview.src} alt={preview.file.name} />}<button type="button" aria-label={`Remove ${preview.file.name}`} onClick={() => setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}><X size={14} /></button></div>)}</div>}
    <div className="composer-bottom">{!user.demoMode && <label className="composer-upload"><ImagePlus size={18} /><span>Photo / video</span><input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" multiple onChange={chooseFiles} /></label>}{user.demoMode && <span className="demo-post-note">Demo post: saved only in this demo session</span>}<small>{body.length}/5000</small><button className="button-primary button-small" disabled={busy || (!body.trim() && !files.length)} type="submit">{busy ? 'Posting…' : 'Post'} <Send size={15} /></button></div>
  </form>
}

function EditPostModal({ post, onClose, onSave, toast }) {
  const [body, setBody] = useState(post.body)
  const [keepIds, setKeepIds] = useState(post.images.map((image) => image.id))
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const previews = useMemo(() => files.map((file) => ({ file, src: URL.createObjectURL(file) })), [files])
  useEffect(() => () => previews.forEach((preview) => URL.revokeObjectURL(preview.src)), [previews])

  async function save(event) {
    event.preventDefault()
    const form = new FormData()
    form.append('body', body)
    form.append('keepImageIds', JSON.stringify(keepIds))
    files.forEach((file) => form.append('images', file))
    setBusy(true)
    try {
      const data = await api(`/api/posts/${post.id}`, { method: 'PUT', body: form })
      onSave(data.post)
      toast('Post updated.')
      onClose()
    } catch (error) { toast(error.message, 'error') }
    finally { setBusy(false) }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <form className="modal-panel edit-modal" onSubmit={save}>
      <div className="modal-heading"><div><span className="eyebrow">YOUR UPDATE</span><h2>Edit post</h2></div><button className="icon-button" type="button" aria-label="Close edit post" onClick={onClose}><X /></button></div>
      <textarea className="edit-body" aria-label="Post text" value={body} onChange={(event) => setBody(event.target.value)} maxLength={5000} rows="6" />
      {post.images.length > 0 && <div className="edit-image-list">{post.images.map((image) => <label key={image.id} className={`edit-image ${keepIds.includes(image.id) ? '' : 'removed'}`}>{image.mimeType === 'video/mp4' ? <video src={image.imagePath} controls /> : <img src={image.imagePath} alt={image.originalName || 'Attached image'} />}<input type="checkbox" checked={keepIds.includes(image.id)} onChange={(event) => setKeepIds((current) => event.target.checked ? [...current, image.id] : current.filter((id) => id !== image.id))} /><span>{keepIds.includes(image.id) ? 'Keep media' : 'Remove media'}</span></label>)}</div>}
      <div className="edit-tools"><label className="composer-upload"><ImagePlus size={18} /><span>Add media</span><input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" multiple onChange={(event) => setFiles((current) => [...current, ...[...event.target.files].slice(0, 6 - current.length)])} /></label><small>{keepIds.length + files.length} / 6</small></div>
      {previews.length > 0 && <div className="composer-previews">{previews.map((preview, index) => <div className="preview-tile" key={`${preview.file.name}-${index}`}>{preview.file.type === 'video/mp4' ? <video src={preview.src} controls muted /> : <img src={preview.src} alt={preview.file.name} />}<button type="button" aria-label="Remove media" onClick={() => setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}><X size={14} /></button></div>)}</div>}
      <div className="modal-actions"><button className="button-secondary" type="button" onClick={onClose}>Cancel</button><button className="button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
    </form>
  </div>
}

function Comments({ post, user, toast, onCountChange, readOnly = false, demoMode = false }) {
  const [comments, setComments] = useState([])
  const [body, setBody] = useState('')
  const [replyTo, setReplyTo] = useState(null)
  const [editing, setEditing] = useState(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    api(`/api/posts/${post.id}/comments`).then((data) => setComments(data.comments)).catch((error) => toast(error.message, 'error')).finally(() => setLoading(false))
  }, [post.id, toast])

  async function submit(event) {
    event.preventDefault()
    if (!body.trim()) return
    try {
      if (editing) {
        const data = await api(`/api/comments/${editing}`, { method: 'PUT', body: jsonBody({ body }) })
        setComments((current) => current.map((comment) => comment.id === editing ? { ...comment, body: data.body } : comment))
      } else {
        const data = await api(`/api/posts/${post.id}/comments`, { method: 'POST', body: jsonBody({ body, parentId: replyTo }) })
        setComments((current) => [...current, data.comment])
        onCountChange(1)
      }
      setBody('')
      setEditing(null)
      setReplyTo(null)
    } catch (error) { toast(error.message, 'error') }
  }
  async function remove(commentId) {
    if (!window.confirm('Delete this comment and any replies?')) return
    try {
      await api(`/api/comments/${commentId}`, { method: 'DELETE' })
      const removed = comments.filter((item) => item.id === commentId || item.parentId === commentId).length
      setComments((current) => current.filter((item) => item.id !== commentId && item.parentId !== commentId))
      onCountChange(-removed)
    } catch (error) { toast(error.message, 'error') }
  }
  const roots = comments.filter((comment) => !comment.parentId)
  return <div className="comments-area">
    {loading ? <div className="inline-loading">Loading comments…</div> : roots.length === 0 ? <p className="empty-comments">No comments yet. Start the conversation.</p> : roots.map((comment) => <div className="comment-group" key={comment.id}>
      <CommentItem comment={comment} user={user} readOnly={readOnly} demoMode={demoMode} onReply={() => { setReplyTo(comment.id); setEditing(null); document.querySelector('.comment-input')?.focus() }} onEdit={() => { setEditing(comment.id); setReplyTo(null); setBody(comment.body) }} onDelete={remove} />
      {comments.filter((reply) => Number(reply.parentId) === Number(comment.id)).map((reply) => <CommentItem key={reply.id} comment={reply} user={user} readOnly={readOnly} demoMode={demoMode} onReply={() => { setReplyTo(comment.id); setEditing(null); document.querySelector('.comment-input')?.focus() }} onEdit={() => { setEditing(reply.id); setReplyTo(null); setBody(reply.body) }} onDelete={remove} nested />)}
    </div>)}
    {!readOnly && <form className="comment-form" onSubmit={submit}><Avatar name={user.username} src={user.avatarPath} size="sm" /><input className="comment-input" value={body} onChange={(event) => setBody(event.target.value)} maxLength={2000} placeholder={editing ? 'Edit your comment…' : replyTo ? 'Write a reply…' : 'Write a comment…'} /><button className="icon-button send-comment" type="submit" aria-label={editing ? 'Save comment' : 'Send comment'} disabled={!body.trim()}><Send size={16} /></button></form>}
    {(replyTo || editing) && !readOnly && <button className="cancel-reply" type="button" onClick={() => { setReplyTo(null); setEditing(null); setBody('') }}>Cancel {editing ? 'edit' : 'reply'}</button>}
  </div>
}

function CommentItem({ comment, user, onReply, onEdit, onDelete, readOnly = false, demoMode = false, nested = false }) {
  return <div className={`comment-row ${nested ? 'nested-comment' : ''}`}>
    <Avatar name={comment.username} src={comment.avatarPath} size="sm" />
    <div className="comment-content"><div className="comment-bubble"><strong>{comment.username}</strong><p>{comment.body}</p></div><div className="comment-actions"><span>{formatDate(comment.createdAt)}</span>{!readOnly && <><button type="button" onClick={onReply}>Reply</button>{!demoMode && Number(user.id) === Number(comment.userId) && <><button type="button" onClick={onEdit}>Edit</button><button type="button" onClick={() => onDelete(comment.id)}>Delete</button></>}</>}</div></div>
  </div>
}

function LikesModal({ postId, toast, onClose }) {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    api(`/api/posts/${postId}/likes`).then((data) => setUsers(data.users)).catch((error) => toast(error.message, 'error')).finally(() => setLoading(false))
  }, [postId, toast])
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <div className="modal-panel likes-modal" role="dialog" aria-modal="true" aria-labelledby="likes-heading">
      <div className="modal-heading"><div><span className="eyebrow">POST REACTIONS</span><h2 id="likes-heading">Likes</h2></div><button className="icon-button" type="button" aria-label="Close likes" onClick={onClose}><X /></button></div>
      {loading ? <div className="inline-loading">Loading likes…</div> : users.length ? <div className="likes-list">{users.map((person) => <div className="likes-person" key={person.id}><Avatar name={person.username} src={person.avatarPath} size="sm" /><strong>{person.username}</strong></div>)}</div> : <p className="empty-comments">No likes yet.</p>}
    </div>
  </div>
}

function PostCard({ post, user, onUpdate, onRemove, toast, onOpenImages, onShowLikes }) {
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [liked, setLiked] = useState(post.likedByMe)
  const [likeCount, setLikeCount] = useState(Number(post.likeCount))
  const [commentCount, setCommentCount] = useState(Number(post.commentCount))
  const [likeBusy, setLikeBusy] = useState(false)
  const [heartVisible, setHeartVisible] = useState(false)
  const imageClickTimer = useRef(null)
  const ownPost = Number(post.userId) === Number(user.id)

  async function setPostLiked(nextLiked) {
    if (likeBusy || nextLiked === liked) return
    const previousLiked = liked
    const previousCount = likeCount
    setLikeBusy(true)
    setLiked(nextLiked)
    setLikeCount(previousCount + (nextLiked ? 1 : -1))
    try {
      const data = await api(`/api/posts/${post.id}/like`, { method: 'POST', body: jsonBody({ liked: nextLiked }) })
      setLiked(data.liked)
      setLikeCount(data.likeCount)
    } catch (error) {
      setLiked(previousLiked)
      setLikeCount(previousCount)
      toast(error.message, 'error')
    } finally { setLikeBusy(false) }
  }
  function toggleLike() { setPostLiked(!liked) }
  function imageClick(images, index) {
    window.clearTimeout(imageClickTimer.current)
    imageClickTimer.current = window.setTimeout(() => onOpenImages(images, index), 240)
  }
  function doubleClickLike() {
    window.clearTimeout(imageClickTimer.current)
    setHeartVisible(true)
    if (!liked) setPostLiked(true)
  }
  useEffect(() => () => window.clearTimeout(imageClickTimer.current), [])
  useEffect(() => {
    if (!heartVisible) return undefined
    const timer = window.setTimeout(() => setHeartVisible(false), 700)
    return () => window.clearTimeout(timer)
  }, [heartVisible])
  async function copyLink() {
    const url = new URL(window.location.href)
    url.hash = `post-${post.id}`
    let copied = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url.toString())
        copied = true
      }
    } catch { /* Fall back for LAN pages that are not considered secure contexts. */ }
    if (!copied) {
      const field = document.createElement('textarea')
      field.value = url.toString()
      field.style.position = 'fixed'
      field.style.opacity = '0'
      document.body.append(field)
      field.select()
      copied = document.execCommand('copy')
      field.remove()
    }
    toast(copied ? 'Post link copied.' : 'Clipboard access is unavailable in this browser.', copied ? 'success' : 'error')
    setMenuOpen(false)
  }
  async function deletePost() {
    if (!window.confirm('Delete this post? This also removes its images and comments.')) return
    try { await api(`/api/posts/${post.id}`, { method: 'DELETE' }); onRemove(post.id); toast('Post deleted.') }
    catch (error) { toast(error.message, 'error') }
  }

  return <article className="post-card panel" id={`post-${post.id}`}>
    <div className="post-header"><Avatar name={post.username} src={post.avatarPath} /><div className="post-author"><strong>{post.username}</strong><span>{post.designation || post.department || `Employee ${post.employeeId}`} <i>·</i> {formatDate(post.createdAt)}{post.updatedAt !== post.createdAt && ' · Edited'}</span></div>
    <div className="post-menu-wrap"><button className="icon-button" type="button" aria-label="Post options" aria-expanded={menuOpen} onClick={() => setMenuOpen((current) => !current)}><MoreHorizontal /></button>{menuOpen && <div className="post-menu" role="menu">{ownPost && !user.demoMode && <button type="button" role="menuitem" onClick={() => { setEditing(true); setMenuOpen(false) }}><Pencil size={15} /> Edit post</button>}{!user.demoMode && (ownPost || user.role === 'admin') && <button type="button" role="menuitem" onClick={deletePost}><Trash2 size={15} /> Delete post</button>}<button type="button" role="menuitem" onClick={copyLink}><Share2 size={15} /> Copy post link</button></div>}</div>
    </div>
    {post.body && <p className="post-body">{post.body}</p>}
    {!!post.images.length && <div className="post-media-wrap"><PhotoGrid images={post.images} onImageClick={imageClick} onDoubleClick={doubleClickLike} />{heartVisible && <Heart className="like-heart-burst" fill="currentColor" />}</div>}
    <div className="post-stats"><button type="button" onClick={() => onShowLikes(post.id)}><i className="like-dot"><ThumbsUp size={11} /></i>{likeCount} {likeCount === 1 ? 'like' : 'likes'}</button><button type="button" onClick={() => setCommentsOpen((current) => !current)}>{commentCount} {commentCount === 1 ? 'comment' : 'comments'}</button></div>
    <div className="post-actions"><button type="button" className={liked ? 'is-liked' : ''} onClick={toggleLike} disabled={likeBusy}><ThumbsUp size={17} /> Like</button><button type="button" className={commentsOpen ? 'action-active' : ''} onClick={() => setCommentsOpen((current) => !current)}><MessageCircle size={17} /> Comment</button><button type="button" onClick={copyLink}><Share2 size={17} /> Share</button></div>
    {commentsOpen && <Comments post={post} user={user} toast={toast} onCountChange={(change) => setCommentCount((count) => count + change)} demoMode={user.demoMode} />}
    {editing && <EditPostModal post={post} onClose={() => setEditing(false)} toast={toast} onSave={(updated) => onUpdate(updated)} />}
  </article>
}

export default function FeedView({ user, mode = 'home', search = '', toast, title }) {
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(true)
  const [gallery, setGallery] = useState(null)
  const [galleryIndex, setGalleryIndex] = useState(0)
  const [likesPostId, setLikesPostId] = useState(null)

  useEffect(() => {
    const params = new URLSearchParams()
    if (mode === 'mine') params.set('mine', 'true')
    if (mode === 'explore') params.set('trending', 'true')
    if (search.trim()) params.set('q', search.trim())
    setLoading(true)
    api(`/api/feed?${params}`).then((data) => {
      const nextPosts = mode === 'photos' ? data.posts.filter((post) => post.images.length) : data.posts
      setPosts(nextPosts)
    }).catch((error) => toast(error.message, 'error')).finally(() => setLoading(false))
  }, [mode, search, toast])

  function updatePost(updated) { setPosts((current) => current.map((post) => post.id === updated.id ? updated : post)) }

  return <section className="feed-view">
    <div className="page-title-row"><div><span className="eyebrow">{mode === 'explore' ? 'WHAT YOUR TEAM IS SHARING' : 'YOUR TEAM, IN THE LOOP'}</span><h1>{title || (mode === 'mine' ? 'My posts' : mode === 'photos' ? 'Photos' : mode === 'explore' ? 'Trending' : 'Home')}</h1></div><span className="feed-date">{new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}</span></div>
    {mode === 'home' && <StoriesTray user={user} toast={toast} />}
    {mode === 'home' && <PostComposer user={user} toast={toast} onCreated={(post) => setPosts((current) => [post, ...current])} />}
    {search && <p className="search-summary">Showing matching posts for <strong>“{search}”</strong></p>}
    {loading ? <div className="feed-loading"><span className="loader" /> Loading updates</div> : posts.length ? <div className="post-list">{posts.map((post) => <PostCard key={post.id} post={post} user={user} toast={toast} onUpdate={updatePost} onRemove={(id) => setPosts((current) => current.filter((item) => item.id !== id))} onShowLikes={setLikesPostId} onOpenImages={(images, index) => { setGallery(images); setGalleryIndex(index) }} />)}</div> : <div className="empty-state panel"><div className="empty-icon"><MessageCircle /></div><h2>{search ? 'Nothing found yet' : mode === 'mine' ? 'Your story starts here' : mode === 'photos' ? 'No photos shared yet' : 'A fresh start'}</h2><p>{search ? 'Try another phrase or broaden your search.' : mode === 'mine' ? 'Once you share an update, it will appear here.' : mode === 'photos' ? 'Photos shared by your organization will show up here.' : 'There are no updates yet. Start a conversation with your team.'}</p></div>}
    {gallery && <ImageViewer gallery={gallery} index={galleryIndex} onClose={() => setGallery(null)} />}
    {likesPostId !== null && <LikesModal postId={likesPostId} toast={toast} onClose={() => setLikesPostId(null)} />}
  </section>
}
