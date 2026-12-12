"use client";

import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
} from "lucide-react";
import { toast } from "sonner";
import { createAppSocket } from "@/lib/socket-client";
import type { Socket } from "socket.io-client";

import { useSession } from "@/components/dashboard/session-provider";
import { SessionGuard } from "@/components/dashboard/session-guard";

interface BroadcastProgress {
    broadcastId: string;
    status: "running" | "completed";
    total: number;
    sent: number;
    failed: number;
    current?: string | null;
    progress?: number;
    errors?: { jid: string; error: string }[];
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

export default function BroadcastPage() {
    const { sessionId } = useSession();
    const [contacts, setContacts] = useState("");
    const [message, setMessage] = useState("");
    const [imageUrl, setImageUrl] = useState<string | null>(null);
    const [videoUrl, setVideoUrl] = useState<string | null>(null);
    const [delay, setDelay] = useState([2000]);
    const [loading, setLoading] = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [uploadingVideo, setUploadingVideo] = useState(false);
    const [broadcastProgress, setBroadcastProgress] = useState<BroadcastProgress | null>(null);

    // Templates state
    const [templates, setTemplates] = useState<BroadcastTemplate[]>([]);
    const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
    const [saveDialogOpen, setSaveDialogOpen] = useState(false);
    const [templateName, setTemplateName] = useState("");
    const [savingTemplate, setSavingTemplate] = useState(false);

    const socketRef = useRef<Socket | null>(null);
    const imageInputRef = useRef<HTMLInputElement | null>(null);
    const videoInputRef = useRef<HTMLInputElement | null>(null);

    const fetchTemplates = async () => {
        try {
            const res = await fetch("/api/templates");
            const data = await res.json();
            if (res.ok && data.status) {
                setTemplates(data.data || []);
            }
        } catch {
            // Non-fatal on initial load
        }
    };

    useEffect(() => {
        fetchTemplates();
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
                if (data.failed === 0) {
                    toast.success(`Broadcast selesai! ${data.sent} pesan terkirim.`);
                } else {
                    toast.warning(`Broadcast selesai. ${data.sent} terkirim, ${data.failed} gagal.`);
                }
            }
        });

        socketRef.current = socket;

        return () => {
            socket.disconnect();
        };
    }, [sessionId]);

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
                if (kind === "image") {
                    setImageUrl(data.data.url);
                } else {
                    setVideoUrl(data.data.url);
                }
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
        if (!templateName.trim()) {
            return toast.error("Please enter a template name");
        }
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
            const res = await fetch(`/api/templates/${selectedTemplateId}`, {
                method: "DELETE",
            });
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

    const handleSend = async () => {
        if (!sessionId) return toast.error("No active session found");
        if (!message.trim() && !imageUrl && !videoUrl) {
            return toast.error("Add a message, image, or video");
        }
        setLoading(true);
        setBroadcastProgress(null);

        try {
            const normalizeRecipient = (raw: string) => {
                if (raw.includes("@")) return raw;
                let digits = raw.replace(/\D/g, "");
                if (digits.length === 11 && digits.startsWith("0")) {
                    digits = digits.slice(1);
                }
                if (digits.length === 10) {
                    digits = `91${digits}`;
                }
                return `${digits}@s.whatsapp.net`;
            };

            const recipients = contacts
                .split(/[\n,]+/)
                .map((s) => s.trim())
                .filter(Boolean)
                .map(normalizeRecipient)
                .filter((jid) => jid !== "@s.whatsapp.net");

            if (recipients.length === 0) {
                toast.error("No recipients specified");
                setLoading(false);
                return;
            }

            const res = await fetch(`/api/messages/${encodeURIComponent(sessionId)}/broadcast`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    recipients,
                    message: message.trim() || null,
                    imageUrl,
                    videoUrl,
                    delay: delay[0],
                }),
            });

            const data = await res.json();

            if (res.ok) {
                toast.info(`Broadcast dimulai untuk ${recipients.length} penerima...`);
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

    const recipientCount = contacts.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean).length;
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
                        Kirim pesan massal dengan template tersimpan (Teks, Gambar, dan Video).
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
                            <CardTitle>Recipients</CardTitle>
                            <CardDescription>Enter phone numbers separated by comma or new line.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="space-y-2">
                                <Label>Target Numbers (e.g., 628123456789)</Label>
                                <Textarea
                                    placeholder={"628123456789\n628987654321"}
                                    className="min-h-[260px] font-mono text-sm"
                                    value={contacts}
                                    onChange={(e) => setContacts(e.target.value)}
                                    disabled={loading}
                                />
                                <p className="text-xs text-muted-foreground">{recipientCount} numbers identified</p>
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
                                <Label>Message / Caption</Label>
                                <Textarea
                                    placeholder="Type your message or media caption here..."
                                    className="min-h-[130px]"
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
                                                className="w-full h-32 object-cover"
                                            />
                                        </div>
                                    ) : (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="w-full h-24 border-dashed flex-col gap-1"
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
                                                className="w-full h-32 object-contain"
                                            />
                                        </div>
                                    ) : (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="w-full h-24 border-dashed flex-col gap-1"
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

                            <div className="space-y-4 pt-2">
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

                                <Button
                                    className="w-full"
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
                                    ) : (
                                        <Send className="mr-2 h-4 w-4" />
                                    )}
                                    {loading ? "Broadcasting..." : "Start Broadcast"}
                                </Button>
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
                                : "border-blue-500/30 bg-blue-50/30 dark:bg-blue-950/10"
                        }`}
                    >
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-lg">
                                {broadcastProgress.status === "running" ? (
                                    <>
                                        <Radio className="h-5 w-5 text-blue-500 animate-pulse" />
                                        <span>Broadcast In Progress</span>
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

                            {broadcastProgress.status === "completed" &&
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
        </SessionGuard>
    );
}
