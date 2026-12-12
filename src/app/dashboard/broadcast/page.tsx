"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { Progress } from "@/components/ui/progress";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
    DialogDescription,
} from "@/components/ui/dialog";
import {
    RefreshCw,
    Send,
    CheckCircle2,
    XCircle,
    Radio,
    Clock,
    AlertTriangle,
    Image as ImageIcon,
    Video,
    BookmarkPlus,
    Save,
    Trash2,
    X,
    FileText,
    Upload,
    Users,
    FileSpreadsheet,
    StopCircle,
    History,
    RotateCcw,
    CalendarClock,
    Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { createAppSocket } from "@/lib/socket-client";
import type { Socket } from "socket.io-client";

import { useSession } from "@/components/dashboard/session-provider";
import { SessionGuard } from "@/components/dashboard/session-guard";

interface BroadcastProgress {
    broadcastId: string;
    status: "running" | "completed" | "cancelled";
    total: number;
    sent: number;
    failed: number;
    current?: string | null;
    progress?: number;
    errors?: { jid: string; name?: string; error: string }[];
    startedAt?: string;
    completedAt?: string;
}

interface BroadcastTemplate {
    id: string;
    name: string;
    message: string | null;
    imageUrl: string | null;
    videoUrl: string | null;
    updatedAt: string;
}

interface RecipientList {
    id: string;
    name: string;
    contacts: string;
    updatedAt: string;
}

interface BroadcastHistoryItem {
    id: string;
    broadcastId: string;
    sessionId: string;
    templateName: string | null;
    message: string | null;
    imageUrl: string | null;
    videoUrl: string | null;
    total: number;
    sent: number;
    failed: number;
    status: "SCHEDULED" | "RUNNING" | "COMPLETED" | "CANCELLED" | "FAILED";
    errors: { jid: string; name?: string; error: string }[] | null;
    scheduledAt: string | null;
    createdAt: string;
}

interface ParsedRecipient {
    jid: string;
    name?: string;
}

function normalizePhoneToJid(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (trimmed.includes("@")) return trimmed;
    let digits = trimmed.replace(/\D/g, "");
    if (digits.length === 11 && digits.startsWith("0")) {
        digits = digits.slice(1);
    }
    if (digits.length === 10) {
        digits = `91${digits}`;
    }
    return digits ? `${digits}@s.whatsapp.net` : "";
}

function parseContactLines(text: string): ParsedRecipient[] {
    const seen = new Set<string>();
    const result: ParsedRecipient[] = [];

    const lines = text.split(/\r?\n/);
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        // Check if line has comma/tab/semicolon separating number & name
        const parts = line.split(/[,;\t]+/).map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
            const firstDigits = parts[0].replace(/\D/g, "");
            const secondDigits = parts[1].replace(/\D/g, "");
            let phonePart = parts[0];
            let namePart: string | undefined = parts[1];

            // Support "Name, 9876543210" as well as "9876543210, Name"
            if (firstDigits.length < 7 && (secondDigits.length >= 7 || parts[1].includes("@"))) {
                phonePart = parts[1];
                namePart = parts[0];
            }

            const jid = normalizePhoneToJid(phonePart);
            if (!jid || seen.has(jid)) continue;
            seen.add(jid);
            result.push({ jid, name: namePart });
        } else {
            const jid = normalizePhoneToJid(line);
            if (!jid || seen.has(jid)) continue;
            seen.add(jid);
            result.push({ jid });
        }
    }

    return result;
}

export default function BroadcastPage() {
    const { sessionId } = useSession();
    const [contacts, setContacts] = useState("");
    const [message, setMessage] = useState("");
    const [imageUrl, setImageUrl] = useState<string | null>(null);
    const [videoUrl, setVideoUrl] = useState<string | null>(null);
    const [delay, setDelay] = useState([2000]);
    const [loading, setLoading] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [uploadingVideo, setUploadingVideo] = useState(false);
    const [broadcastProgress, setBroadcastProgress] = useState<BroadcastProgress | null>(null);

    // Scheduling state
    const [scheduleEnabled, setScheduleEnabled] = useState(false);
    const [scheduledAt, setScheduledAt] = useState("");

    // Templates state
    const [templates, setTemplates] = useState<BroadcastTemplate[]>([]);
    const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
    const [saveDialogOpen, setSaveDialogOpen] = useState(false);
    const [templateName, setTemplateName] = useState("");
    const [savingTemplate, setSavingTemplate] = useState(false);

    // Recipient lists state
    const [recipientLists, setRecipientLists] = useState<RecipientList[]>([]);
    const [selectedListId, setSelectedListId] = useState<string>("");
    const [saveListDialogOpen, setSaveListDialogOpen] = useState(false);
    const [listName, setListName] = useState("");
    const [savingList, setSavingList] = useState(false);

    // Broadcast history state
    const [histories, setHistories] = useState<BroadcastHistoryItem[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(false);

    const socketRef = useRef<Socket | null>(null);
    const imageInputRef = useRef<HTMLInputElement | null>(null);
    const videoInputRef = useRef<HTMLInputElement | null>(null);
    const csvInputRef = useRef<HTMLInputElement | null>(null);

    const parsedRecipients = useMemo(() => parseContactLines(contacts), [contacts]);

    const fetchTemplates = async () => {
        try {
            const res = await fetch("/api/templates");
            const data = await res.json();
            if (res.ok && data.status) setTemplates(data.data || []);
        } catch {
            // non-fatal
        }
    };

    const fetchRecipientLists = async () => {
        try {
            const res = await fetch("/api/recipient-lists");
            const data = await res.json();
            if (res.ok && data.status) setRecipientLists(data.data || []);
        } catch {
            // non-fatal
        }
    };

    const fetchHistory = async () => {
        setLoadingHistory(true);
        try {
            const res = await fetch("/api/broadcast-history");
            const data = await res.json();
            if (res.ok && data.status) setHistories(data.data || []);
        } catch {
            // non-fatal
        } finally {
            setLoadingHistory(false);
        }
    };

    useEffect(() => {
        fetchTemplates();
        fetchRecipientLists();
        fetchHistory();
    }, []);

    useEffect(() => {
        if (!sessionId) return;

        const socket = createAppSocket();

        socket.on("connect", () => {
            socket.emit("join-session", sessionId);
        });

        socket.on("broadcast.progress", (data: BroadcastProgress) => {
            setBroadcastProgress(data);

            if (data.status === "completed") {
                setLoading(false);
                setCancelling(false);
                fetchHistory();
                if (data.failed === 0) {
                    toast.success(`Broadcast selesai! ${data.sent} pesan terkirim.`);
                } else {
                    toast.warning(`Broadcast selesai. ${data.sent} terkirim, ${data.failed} gagal.`);
                }
            } else if (data.status === "cancelled") {
                setLoading(false);
                setCancelling(false);
                fetchHistory();
                toast.info(`Broadcast cancelled (${data.sent} sent before stop).`);
            }
        });

        socketRef.current = socket;

        return () => {
            socket.disconnect();
        };
    }, [sessionId]);

    // --- Template handlers ---
    const handleSelectTemplate = (id: string) => {
        setSelectedTemplateId(id);
        const tpl = templates.find((t) => t.id === id);
        if (!tpl) return;
        setMessage(tpl.message || "");
        setImageUrl(tpl.imageUrl || null);
        setVideoUrl(tpl.videoUrl || null);
        toast.success(`Template "${tpl.name}" loaded`);
    };

    const handleClearContent = () => {
        setSelectedTemplateId("");
        setMessage("");
        setImageUrl(null);
        setVideoUrl(null);
    };

    const handleMediaUpload = async (file: File, kind: "image" | "video") => {
        const setUploading = kind === "image" ? setUploadingImage : setUploadingVideo;
        setUploading(true);
        try {
            const formData = new FormData();
            formData.append("file", file);
            formData.append("kind", kind);

            const res = await fetch("/api/templates/media", {
                method: "POST",
                body: formData,
            });
            const data = await res.json();

            if (res.ok && data.status) {
                if (kind === "image") setImageUrl(data.data.url);
                else setVideoUrl(data.data.url);
                toast.success(`${kind === "image" ? "Image" : "Video"} uploaded`);
            } else {
                toast.error(data.message || `Failed to upload ${kind}`);
            }
        } catch {
            toast.error(`Error uploading ${kind}`);
        } finally {
            setUploading(false);
        }
    };

    const handleSaveNewTemplate = async () => {
        if (!templateName.trim()) return toast.error("Please enter a template name");
        if (!message.trim() && !imageUrl && !videoUrl) {
            return toast.error("Add a message, image, or video before saving");
        }

        setSavingTemplate(true);
        try {
            const res = await fetch("/api/templates", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: templateName.trim(),
                    message: message.trim() || null,
                    imageUrl,
                    videoUrl,
                }),
            });
            const data = await res.json();
            if (res.ok && data.status) {
                toast.success(`Template "${data.data.name}" saved`);
                setTemplates((prev) => [data.data, ...prev]);
                setSelectedTemplateId(data.data.id);
                setTemplateName("");
                setSaveDialogOpen(false);
            } else {
                toast.error(data.message || "Failed to save template");
            }
        } catch {
            toast.error("Error saving template");
        } finally {
            setSavingTemplate(false);
        }
    };

    const handleUpdateTemplate = async () => {
        if (!selectedTemplateId) return;
        if (!message.trim() && !imageUrl && !videoUrl) {
            return toast.error("Template cannot be completely empty");
        }

        setSavingTemplate(true);
        try {
            const res = await fetch(`/api/templates/${selectedTemplateId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    message: message.trim() || null,
                    imageUrl,
                    videoUrl,
                }),
            });
            const data = await res.json();
            if (res.ok && data.status) {
                toast.success(`Template "${data.data.name}" updated`);
                setTemplates((prev) => prev.map((t) => (t.id === selectedTemplateId ? data.data : t)));
            } else {
                toast.error(data.message || "Failed to update template");
            }
        } catch {
            toast.error("Error updating template");
        } finally {
            setSavingTemplate(false);
        }
    };

    const handleDeleteTemplate = async () => {
        if (!selectedTemplateId) return;
        const tpl = templates.find((t) => t.id === selectedTemplateId);
        try {
            const res = await fetch(`/api/templates/${selectedTemplateId}`, { method: "DELETE" });
            const data = await res.json();
            if (res.ok && data.status) {
                toast.success(`Template "${tpl?.name || ""}" deleted`);
                setTemplates((prev) => prev.filter((t) => t.id !== selectedTemplateId));
                setSelectedTemplateId("");
            } else {
                toast.error(data.message || "Failed to delete template");
            }
        } catch {
            toast.error("Error deleting template");
        }
    };

    // --- Recipient List & CSV handlers ---
    const handleSelectRecipientList = (id: string) => {
        setSelectedListId(id);
        const list = recipientLists.find((l) => l.id === id);
        if (!list) return;
        setContacts(list.contacts);
        toast.success(`List "${list.name}" loaded`);
    };

    const handleSaveNewList = async () => {
        if (!listName.trim()) return toast.error("Please enter a list name");
        if (!contacts.trim()) return toast.error("Add some numbers before saving");

        setSavingList(true);
        try {
            const res = await fetch("/api/recipient-lists", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: listName.trim(), contacts: contacts.trim() }),
            });
            const data = await res.json();
            if (res.ok && data.status) {
                toast.success(`List "${data.data.name}" saved`);
                setRecipientLists((prev) => [data.data, ...prev]);
                setSelectedListId(data.data.id);
                setListName("");
                setSaveListDialogOpen(false);
            } else {
                toast.error(data.message || "Failed to save list");
            }
        } catch {
            toast.error("Error saving list");
        } finally {
            setSavingList(false);
        }
    };

    const handleUpdateList = async () => {
        if (!selectedListId || !contacts.trim()) return;
        setSavingList(true);
        try {
            const res = await fetch(`/api/recipient-lists/${selectedListId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ contacts: contacts.trim() }),
            });
            const data = await res.json();
            if (res.ok && data.status) {
                toast.success(`List "${data.data.name}" updated`);
                setRecipientLists((prev) => prev.map((l) => (l.id === selectedListId ? data.data : l)));
            } else {
                toast.error(data.message || "Failed to update list");
            }
        } catch {
            toast.error("Error updating list");
        } finally {
            setSavingList(false);
        }
    };

    const handleDeleteList = async () => {
        if (!selectedListId) return;
        const list = recipientLists.find((l) => l.id === selectedListId);
        try {
            const res = await fetch(`/api/recipient-lists/${selectedListId}`, { method: "DELETE" });
            const data = await res.json();
            if (res.ok && data.status) {
                toast.success(`List "${list?.name || ""}" deleted`);
                setRecipientLists((prev) => prev.filter((l) => l.id !== selectedListId));
                setSelectedListId("");
            } else {
                toast.error(data.message || "Failed to delete list");
            }
        } catch {
            toast.error("Error deleting list");
        }
    };

    const handleCsvImport = async (file: File) => {
        try {
            const text = await file.text();
            const rawLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            // Skip common CSV header row if present
            const filtered = rawLines.filter((line, idx) => {
                if (idx === 0 && /^(phone|number|mobile|contact|name)/i.test(line)) return false;
                return true;
            });

            const combined = contacts.trim() ? `${contacts.trim()}\n${filtered.join("\n")}` : filtered.join("\n");
            const deduped = parseContactLines(combined);
            const formatted = deduped
                .map((r) => {
                    const num = r.jid.replace("@s.whatsapp.net", "");
                    return r.name ? `${num}, ${r.name}` : num;
                })
                .join("\n");

            setContacts(formatted);
            toast.success(`Imported ${deduped.length} unique numbers`);
        } catch {
            toast.error("Failed to read file");
        }
    };

    const handleDeduplicate = () => {
        const formatted = parsedRecipients
            .map((r) => {
                const num = r.jid.replace("@s.whatsapp.net", "");
                return r.name ? `${num}, ${r.name}` : num;
            })
            .join("\n");
        setContacts(formatted);
        toast.success(`Cleaned list: ${parsedRecipients.length} unique recipients`);
    };

    // --- Broadcast Send / Cancel / Retry ---
    const handleSend = async () => {
        if (!sessionId) return toast.error("No active session found");
        if (!message.trim() && !imageUrl && !videoUrl) {
            return toast.error("Add a message, image, or video");
        }
        if (parsedRecipients.length === 0) {
            return toast.error("No valid recipients specified");
        }
        if (scheduleEnabled && !scheduledAt) {
            return toast.error("Please select a date & time to schedule");
        }

        setLoading(true);
        if (!scheduleEnabled) {
            setBroadcastProgress(null);
        }

        const activeTpl = templates.find((t) => t.id === selectedTemplateId);

        try {
            const res = await fetch(`/api/messages/${encodeURIComponent(sessionId)}/broadcast`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    recipients: parsedRecipients,
                    templateName: activeTpl?.name || null,
                    message: message.trim() || null,
                    imageUrl,
                    videoUrl,
                    delay: delay[0],
                    scheduledAt: scheduleEnabled ? new Date(scheduledAt).toISOString() : null,
                }),
            });

            const data = await res.json();

            if (res.ok) {
                if (data.scheduled) {
                    toast.success(`Broadcast scheduled for ${parsedRecipients.length} recipients!`);
                    setLoading(false);
                    setScheduleEnabled(false);
                    setScheduledAt("");
                    fetchHistory();
                } else {
                    toast.info(`Broadcast dimulai untuk ${parsedRecipients.length} penerima...`);
                    fetchHistory();
                }
            } else {
                toast.error(data.message || "Failed to start broadcast");
                setLoading(false);
            }
        } catch (e) {
            console.error(e);
            toast.error("Error sending broadcast");
            setLoading(false);
        }
    };

    const handleCancelBroadcast = async (broadcastId: string) => {
        setCancelling(true);
        try {
            const res = await fetch(`/api/messages/broadcast/${encodeURIComponent(broadcastId)}/cancel`, {
                method: "POST",
            });
            const data = await res.json();
            if (res.ok) {
                toast.info("Stopping broadcast...");
                fetchHistory();
            } else {
                toast.error(data.message || "Could not cancel broadcast");
                setCancelling(false);
            }
        } catch {
            toast.error("Failed to cancel broadcast");
            setCancelling(false);
        }
    };

    const handleRetryFailed = (item: BroadcastHistoryItem) => {
        const failedList = item.errors || [];
        if (failedList.length === 0) return;

        const formatted = failedList
            .map((e) => {
                const num = e.jid.replace("@s.whatsapp.net", "");
                return e.name ? `${num}, ${e.name}` : num;
            })
            .join("\n");

        setContacts(formatted);
        setMessage(item.message || "");
        setImageUrl(item.imageUrl || null);
        setVideoUrl(item.videoUrl || null);
        setSelectedTemplateId("");
        toast.info(`Loaded ${failedList.length} failed recipients. Click Start Broadcast to retry.`);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const handleDeleteHistory = async (id: string) => {
        try {
            const res = await fetch(`/api/broadcast-history/${id}`, { method: "DELETE" });
            if (res.ok) {
                setHistories((prev) => prev.filter((h) => h.id !== id));
                toast.success("History entry removed");
            }
        } catch {
            toast.error("Failed to delete entry");
        }
    };

    const recipientCount = parsedRecipients.length;
    const hasContent = Boolean(message.trim() || imageUrl || videoUrl);

    const formatJid = (jid: string) => {
        if (!jid) return "-";
        return jid.replace("@s.whatsapp.net", "").replace("@g.us", " (Group)");
    };

    return (
        <SessionGuard>
            <div className="space-y-6">
                <div>
                    <h2 className="text-xl sm:text-3xl font-bold tracking-tight">Broadcast / Blast</h2>
                    <p className="text-muted-foreground text-sm mt-1">
                        Kirim pesan massal dengan template tersimpan (Teks, Gambar, Video), CSV import &amp; jadwal.
                    </p>
                </div>

                {/* Saved Templates Bar */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <FileText className="h-4 w-4 text-primary" />
                            Saved Templates
                        </CardTitle>
                        <CardDescription>
                            Select a saved template to load message, image &amp; video instantly, or save your current setup.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                            <div className="flex-1">
                                <Select
                                    value={selectedTemplateId}
                                    onValueChange={handleSelectTemplate}
                                    disabled={loading}
                                >
                                    <SelectTrigger>
                                        <SelectValue placeholder="Select a saved template..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {templates.length === 0 ? (
                                            <div className="px-3 py-2 text-xs text-muted-foreground">
                                                No saved templates yet
                                            </div>
                                        ) : (
                                            templates.map((tpl) => (
                                                <SelectItem key={tpl.id} value={tpl.id}>
                                                    <div className="flex items-center gap-2">
                                                        <span>{tpl.name}</span>
                                                        {tpl.imageUrl && (
                                                            <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                                                Image
                                                            </Badge>
                                                        )}
                                                        {tpl.videoUrl && (
                                                            <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                                                Video
                                                            </Badge>
                                                        )}
                                                    </div>
                                                </SelectItem>
                                            ))
                                        )}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={loading || !hasContent || savingTemplate}
                                    onClick={() => {
                                        setTemplateName("");
                                        setSaveDialogOpen(true);
                                    }}
                                >
                                    <BookmarkPlus className="mr-1.5 h-4 w-4" />
                                    Save as Template
                                </Button>

                                {selectedTemplateId && (
                                    <>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            disabled={loading || !hasContent || savingTemplate}
                                            onClick={handleUpdateTemplate}
                                        >
                                            <Save className="mr-1.5 h-4 w-4" />
                                            Update
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            size="sm"
                                            disabled={loading || savingTemplate}
                                            onClick={handleDeleteTemplate}
                                        >
                                            <Trash2 className="mr-1.5 h-4 w-4" />
                                            Delete
                                        </Button>
                                    </>
                                )}

                                {hasContent && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        disabled={loading}
                                        onClick={handleClearContent}
                                    >
                                        Clear
                                    </Button>
                                )}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <div className="grid gap-4 sm:gap-6 grid-cols-1 md:grid-cols-2">
                    {/* Recipients Card */}
                    <Card>
                        <CardHeader>
                            <div className="flex items-start justify-between gap-2">
                                <div>
                                    <CardTitle className="flex items-center gap-2">
                                        <Users className="h-4 w-4" />
                                        Recipients
                                    </CardTitle>
                                    <CardDescription>
                                        10-digit numbers auto-add 91. Add optional name: <code className="text-xs">9876543210, Rahul</code>
                                    </CardDescription>
                                </div>
                                <input
                                    ref={csvInputRef}
                                    type="file"
                                    accept=".csv,.txt"
                                    className="hidden"
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) handleCsvImport(file);
                                        e.target.value = "";
                                    }}
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={loading}
                                    onClick={() => csvInputRef.current?.click()}
                                >
                                    <FileSpreadsheet className="mr-1.5 h-4 w-4" />
                                    Import CSV/TXT
                                </Button>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            {/* Saved Recipient Lists Bar */}
                            <div className="flex flex-wrap gap-2 items-center">
                                <div className="flex-1 min-w-[160px]">
                                    <Select
                                        value={selectedListId}
                                        onValueChange={handleSelectRecipientList}
                                        disabled={loading}
                                    >
                                        <SelectTrigger className="h-8 text-xs">
                                            <SelectValue placeholder="Load saved recipient list..." />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {recipientLists.length === 0 ? (
                                                <div className="px-3 py-2 text-xs text-muted-foreground">
                                                    No saved lists yet
                                                </div>
                                            ) : (
                                                recipientLists.map((list) => (
                                                    <SelectItem key={list.id} value={list.id}>
                                                        {list.name}
                                                    </SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 text-xs"
                                    disabled={loading || !contacts.trim() || savingList}
                                    onClick={() => {
                                        setListName("");
                                        setSaveListDialogOpen(true);
                                    }}
                                >
                                    <BookmarkPlus className="mr-1 h-3.5 w-3.5" />
                                    Save List
                                </Button>
                                {selectedListId && (
                                    <>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            className="h-8 text-xs"
                                            disabled={loading || !contacts.trim() || savingList}
                                            onClick={handleUpdateList}
                                        >
                                            <Save className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            size="sm"
                                            className="h-8 text-xs"
                                            disabled={loading || savingList}
                                            onClick={handleDeleteList}
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                    </>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label>Target Numbers (one per line)</Label>
                                <Textarea
                                    placeholder={"9876543210\n9876543211, Rahul\n919876543212, Priya"}
                                    className="min-h-[250px] font-mono text-sm"
                                    value={contacts}
                                    onChange={(e) => setContacts(e.target.value)}
                                    disabled={loading}
                                />
                                <div className="flex items-center justify-between text-xs text-muted-foreground">
                                    <span>{recipientCount} unique recipients identified</span>
                                    {contacts.trim() && (
                                        <button
                                            type="button"
                                            className="text-primary hover:underline"
                                            disabled={loading}
                                            onClick={handleDeduplicate}
                                        >
                                            Clean &amp; Deduplicate
                                        </button>
                                    )}
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Message & Media Card */}
                    <Card>
                        <CardHeader>
                            <CardTitle>Message &amp; Media Content</CardTitle>
                            <CardDescription>
                                Attach an image, a video, and/or message text for a complete promotional template.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <Label>Message / Caption</Label>
                                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                                        <Sparkles className="h-3 w-3 text-amber-500" />
                                        Use <code className="bg-muted px-1 rounded">{"{name}"}</code> for personalization
                                    </span>
                                </div>
                                <Textarea
                                    placeholder="Hi {name}, check out our latest offer!"
                                    className="min-h-[120px]"
                                    value={message}
                                    onChange={(e) => setMessage(e.target.value)}
                                    disabled={loading}
                                />
                            </div>

                            {/* Hidden file inputs */}
                            <input
                                ref={imageInputRef}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) handleMediaUpload(file, "image");
                                    e.target.value = "";
                                }}
                            />
                            <input
                                ref={videoInputRef}
                                type="file"
                                accept="video/*"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) handleMediaUpload(file, "video");
                                    e.target.value = "";
                                }}
                            />

                            {/* Image & Video Attachments */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {/* Image Box */}
                                <div className="border rounded-lg p-3 space-y-2">
                                    <div className="flex items-center justify-between">
                                        <Label className="text-xs flex items-center gap-1.5">
                                            <ImageIcon className="h-3.5 w-3.5" />
                                            Image (Optional)
                                        </Label>
                                        {imageUrl && (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                className="h-6 w-6"
                                                disabled={loading}
                                                onClick={() => setImageUrl(null)}
                                            >
                                                <X className="h-3.5 w-3.5" />
                                            </Button>
                                        )}
                                    </div>

                                    {imageUrl ? (
                                        <div className="relative rounded-md overflow-hidden border bg-muted/30">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={imageUrl}
                                                alt="Template attachment"
                                                className="w-full h-28 object-cover"
                                            />
                                        </div>
                                    ) : (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="w-full h-20 border-dashed flex-col gap-1"
                                            disabled={loading || uploadingImage}
                                            onClick={() => imageInputRef.current?.click()}
                                        >
                                            {uploadingImage ? (
                                                <RefreshCw className="h-4 w-4 animate-spin" />
                                            ) : (
                                                <Upload className="h-4 w-4 text-muted-foreground" />
                                            )}
                                            <span className="text-xs text-muted-foreground">
                                                {uploadingImage ? "Uploading..." : "Upload Image"}
                                            </span>
                                        </Button>
                                    )}
                                </div>

                                {/* Video Box */}
                                <div className="border rounded-lg p-3 space-y-2">
                                    <div className="flex items-center justify-between">
                                        <Label className="text-xs flex items-center gap-1.5">
                                            <Video className="h-3.5 w-3.5" />
                                            Video (Optional)
                                        </Label>
                                        {videoUrl && (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                className="h-6 w-6"
                                                disabled={loading}
                                                onClick={() => setVideoUrl(null)}
                                            >
                                                <X className="h-3.5 w-3.5" />
                                            </Button>
                                        )}
                                    </div>

                                    {videoUrl ? (
                                        <div className="relative rounded-md overflow-hidden border bg-black">
                                            <video
                                                src={videoUrl}
                                                controls
                                                className="w-full h-28 object-contain"
                                            />
                                        </div>
                                    ) : (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="w-full h-20 border-dashed flex-col gap-1"
                                            disabled={loading || uploadingVideo}
                                            onClick={() => videoInputRef.current?.click()}
                                        >
                                            {uploadingVideo ? (
                                                <RefreshCw className="h-4 w-4 animate-spin" />
                                            ) : (
                                                <Upload className="h-4 w-4 text-muted-foreground" />
                                            )}
                                            <span className="text-xs text-muted-foreground">
                                                {uploadingVideo ? "Uploading..." : "Upload Video"}
                                            </span>
                                        </Button>
                                    )}
                                </div>
                            </div>

                            {imageUrl && videoUrl && (
                                <p className="text-xs text-muted-foreground">
                                    Both image &amp; video attached: recipients will receive the image (with caption) followed by the video.
                                </p>
                            )}

                            <div className="space-y-3 pt-1">
                                <div className="space-y-2">
                                    <Label>Delay: {(delay[0] / 1000).toFixed(1)}s</Label>
                                    <Slider
                                        defaultValue={[2000]}
                                        min={1000}
                                        max={15000}
                                        step={500}
                                        value={delay}
                                        onValueChange={setDelay}
                                        disabled={loading}
                                    />
                                    <p className="text-xs text-muted-foreground">
                                        Delay antar pesan (+ random tambahan untuk menghindari ban).
                                    </p>
                                </div>

                                {/* Schedule Toggle */}
                                <div className="border rounded-lg p-3 space-y-2 bg-muted/20">
                                    <div className="flex items-center justify-between">
                                        <Label htmlFor="schedule-switch" className="text-xs flex items-center gap-1.5 cursor-pointer">
                                            <CalendarClock className="h-3.5 w-3.5 text-primary" />
                                            Schedule for Later
                                        </Label>
                                        <Switch
                                            id="schedule-switch"
                                            checked={scheduleEnabled}
                                            onCheckedChange={setScheduleEnabled}
                                            disabled={loading}
                                        />
                                    </div>
                                    {scheduleEnabled && (
                                        <Input
                                            type="datetime-local"
                                            value={scheduledAt}
                                            onChange={(e) => setScheduledAt(e.target.value)}
                                            disabled={loading}
                                            className="h-8 text-xs"
                                        />
                                    )}
                                </div>

                                <div className="flex gap-2">
                                    <Button
                                        className="flex-1"
                                        onClick={handleSend}
                                        disabled={
                                            loading ||
                                            uploadingImage ||
                                            uploadingVideo ||
                                            !sessionId ||
                                            recipientCount === 0 ||
                                            !hasContent
                                        }
                                    >
                                        {loading ? (
                                            <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                                        ) : scheduleEnabled ? (
                                            <CalendarClock className="mr-2 h-4 w-4" />
                                        ) : (
                                            <Send className="mr-2 h-4 w-4" />
                                        )}
                                        {loading
                                            ? "Broadcasting..."
                                            : scheduleEnabled
                                            ? "Schedule Broadcast"
                                            : "Start Broadcast"}
                                    </Button>

                                    {broadcastProgress?.status === "running" && (
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            disabled={cancelling}
                                            onClick={() => handleCancelBroadcast(broadcastProgress.broadcastId)}
                                        >
                                            <StopCircle className="mr-1.5 h-4 w-4" />
                                            {cancelling ? "Stopping..." : "Cancel"}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Progress Monitoring Card */}
                {broadcastProgress && (
                    <Card
                        className={`border-2 transition-colors ${
                            broadcastProgress.status === "completed"
                                ? broadcastProgress.failed === 0
                                    ? "border-green-500/30 bg-green-50/30 dark:bg-green-950/10"
                                    : "border-yellow-500/30 bg-yellow-50/30 dark:bg-yellow-950/10"
                                : broadcastProgress.status === "cancelled"
                                ? "border-red-500/30 bg-red-50/30 dark:bg-red-950/10"
                                : "border-blue-500/30 bg-blue-50/30 dark:bg-blue-950/10"
                        }`}
                    >
                        <CardHeader className="pb-3">
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <CardTitle className="flex items-center gap-2 text-lg">
                                        {broadcastProgress.status === "running" ? (
                                            <>
                                                <Radio className="h-5 w-5 text-blue-500 animate-pulse" />
                                                <span>Broadcast In Progress</span>
                                            </>
                                        ) : broadcastProgress.status === "cancelled" ? (
                                            <>
                                                <StopCircle className="h-5 w-5 text-red-500" />
                                                <span>Broadcast Cancelled</span>
                                            </>
                                        ) : broadcastProgress.failed === 0 ? (
                                            <>
                                                <CheckCircle2 className="h-5 w-5 text-green-500" />
                                                <span>Broadcast Completed</span>
                                            </>
                                        ) : (
                                            <>
                                                <AlertTriangle className="h-5 w-5 text-yellow-500" />
                                                <span>Broadcast Completed with Errors</span>
                                            </>
                                        )}
                                    </CardTitle>
                                    <CardDescription>ID: {broadcastProgress.broadcastId}</CardDescription>
                                </div>

                                {broadcastProgress.status === "running" && (
                                    <Button
                                        type="button"
                                        variant="destructive"
                                        size="sm"
                                        disabled={cancelling}
                                        onClick={() => handleCancelBroadcast(broadcastProgress.broadcastId)}
                                    >
                                        <StopCircle className="mr-1.5 h-4 w-4" />
                                        {cancelling ? "Stopping..." : "Cancel Broadcast"}
                                    </Button>
                                )}
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="space-y-2">
                                <div className="flex justify-between text-sm">
                                    <span className="text-muted-foreground">Progress</span>
                                    <span className="font-mono font-medium">
                                        {broadcastProgress.sent + broadcastProgress.failed} / {broadcastProgress.total}{" "}
                                        ({broadcastProgress.progress || 0}%)
                                    </span>
                                </div>
                                <Progress value={broadcastProgress.progress || 0} className="h-3" />
                            </div>

                            <div className="grid grid-cols-3 gap-3">
                                <div className="bg-background rounded-lg p-3 text-center border">
                                    <div className="text-2xl font-bold text-green-600">{broadcastProgress.sent}</div>
                                    <div className="text-xs text-muted-foreground flex items-center justify-center gap-1 mt-1">
                                        <CheckCircle2 className="h-3 w-3" /> Terkirim
                                    </div>
                                </div>
                                <div className="bg-background rounded-lg p-3 text-center border">
                                    <div className="text-2xl font-bold text-red-500">{broadcastProgress.failed}</div>
                                    <div className="text-xs text-muted-foreground flex items-center justify-center gap-1 mt-1">
                                        <XCircle className="h-3 w-3" /> Gagal
                                    </div>
                                </div>
                                <div className="bg-background rounded-lg p-3 text-center border">
                                    <div className="text-2xl font-bold text-muted-foreground">
                                        {broadcastProgress.total - broadcastProgress.sent - broadcastProgress.failed}
                                    </div>
                                    <div className="text-xs text-muted-foreground flex items-center justify-center gap-1 mt-1">
                                        <Clock className="h-3 w-3" /> Menunggu
                                    </div>
                                </div>
                            </div>

                            {broadcastProgress.status === "running" && broadcastProgress.current && (
                                <div className="flex items-center gap-2 text-sm px-3 py-2 bg-muted/50 rounded-lg">
                                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-500" />
                                    <span className="text-muted-foreground">Terakhir dikirim ke:</span>
                                    <span className="font-mono font-medium">{formatJid(broadcastProgress.current)}</span>
                                </div>
                            )}

                            {broadcastProgress.status !== "running" &&
                                broadcastProgress.errors &&
                                broadcastProgress.errors.length > 0 && (
                                    <div className="space-y-2">
                                        <h4 className="text-sm font-semibold text-red-600 flex items-center gap-1.5">
                                            <XCircle className="h-4 w-4" />
                                            Failed Recipients ({broadcastProgress.errors.length})
                                        </h4>
                                        <div className="max-h-40 overflow-y-auto bg-red-50 dark:bg-red-950/30 rounded-lg p-2 space-y-1">
                                            {broadcastProgress.errors.map((err, i) => (
                                                <div
                                                    key={i}
                                                    className="flex justify-between items-center text-xs py-1 px-2 bg-background/60 rounded"
                                                >
                                                    <span className="font-mono">{formatJid(err.jid)}</span>
                                                    <span className="text-red-500 truncate ml-2 max-w-[200px]">
                                                        {err.error}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                        </CardContent>
                    </Card>
                )}

                {/* Broadcast History & Scheduled Card */}
                <Card>
                    <CardHeader className="pb-3">
                        <div className="flex items-center justify-between">
                            <div>
                                <CardTitle className="text-base flex items-center gap-2">
                                    <History className="h-4 w-4 text-primary" />
                                    Broadcast History &amp; Scheduled
                                </CardTitle>
                                <CardDescription>
                                    Recent broadcasts, scheduled blasts, and 1-click retry for failed recipients.
                                </CardDescription>
                            </div>
                            <Button variant="ghost" size="sm" onClick={fetchHistory} disabled={loadingHistory}>
                                <RefreshCw className={`h-4 w-4 ${loadingHistory ? "animate-spin" : ""}`} />
                            </Button>
                        </div>
                    </CardHeader>
                    <CardContent>
                        {histories.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-4 text-center">
                                No broadcasts recorded yet.
                            </p>
                        ) : (
                            <div className="space-y-2">
                                {histories.map((item) => (
                                    <div
                                        key={item.id}
                                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 border rounded-lg text-sm"
                                    >
                                        <div className="space-y-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <Badge
                                                    variant={
                                                        item.status === "COMPLETED"
                                                            ? "default"
                                                            : item.status === "RUNNING" || item.status === "SCHEDULED"
                                                            ? "secondary"
                                                            : "destructive"
                                                    }
                                                    className="text-[10px]"
                                                >
                                                    {item.status}
                                                </Badge>
                                                <span className="font-medium truncate">
                                                    {item.templateName || (item.message ? item.message.slice(0, 40) : "Media Broadcast")}
                                                </span>
                                                {item.imageUrl && (
                                                    <Badge variant="outline" className="text-[10px]">Image</Badge>
                                                )}
                                                {item.videoUrl && (
                                                    <Badge variant="outline" className="text-[10px]">Video</Badge>
                                                )}
                                            </div>
                                            <div className="text-xs text-muted-foreground flex flex-wrap gap-3">
                                                <span>Total: {item.total}</span>
                                                <span className="text-green-600">Sent: {item.sent}</span>
                                                <span className="text-red-500">Failed: {item.failed}</span>
                                                {item.status === "SCHEDULED" && item.scheduledAt ? (
                                                    <span>
                                                        Scheduled: {new Date(item.scheduledAt).toLocaleString()}
                                                    </span>
                                                ) : (
                                                    <span>{new Date(item.createdAt).toLocaleString()}</span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 shrink-0">
                                            {(item.status === "RUNNING" || item.status === "SCHEDULED") && (
                                                <Button
                                                    type="button"
                                                    variant="destructive"
                                                    size="sm"
                                                    onClick={() => handleCancelBroadcast(item.broadcastId)}
                                                >
                                                    <StopCircle className="mr-1 h-3.5 w-3.5" />
                                                    Cancel
                                                </Button>
                                            )}
                                            {item.failed > 0 && item.errors && item.errors.length > 0 && (
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => handleRetryFailed(item)}
                                                >
                                                    <RotateCcw className="mr-1 h-3.5 w-3.5" />
                                                    Retry Failed ({item.failed})
                                                </Button>
                                            )}
                                            {item.status !== "RUNNING" && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                                    onClick={() => handleDeleteHistory(item.id)}
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* Save Template Dialog */}
            <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Save Broadcast Template</DialogTitle>
                        <DialogDescription>
                            Give this template a name so you can reuse its message, image, and video anytime.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2 py-2">
                        <Label htmlFor="template-name">Template Name</Label>
                        <Input
                            id="template-name"
                            placeholder="e.g., Promo Video Offer"
                            value={templateName}
                            onChange={(e) => setTemplateName(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") handleSaveNewTemplate();
                            }}
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setSaveDialogOpen(false)} disabled={savingTemplate}>
                            Cancel
                        </Button>
                        <Button onClick={handleSaveNewTemplate} disabled={savingTemplate || !templateName.trim()}>
                            {savingTemplate ? "Saving..." : "Save Template"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Save Recipient List Dialog */}
            <Dialog open={saveListDialogOpen} onOpenChange={setSaveListDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Save Recipient List</DialogTitle>
                        <DialogDescription>
                            Save these numbers so you can load this group anytime with 1 click.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2 py-2">
                        <Label htmlFor="list-name">List Name</Label>
                        <Input
                            id="list-name"
                            placeholder="e.g., VIP Clients"
                            value={listName}
                            onChange={(e) => setListName(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") handleSaveNewList();
                            }}
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setSaveListDialogOpen(false)} disabled={savingList}>
                            Cancel
                        </Button>
                        <Button onClick={handleSaveNewList} disabled={savingList || !listName.trim()}>
                            {savingList ? "Saving..." : "Save List"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </SessionGuard>
    );
}
