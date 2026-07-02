import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Clock, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { EssPageShell, ESS_CARD_CLASS } from "@/components/ess/ess-page-shell";

interface MyTask {
  id: string;
  title: string;
  description: string | null;
  priority: "low" | "normal" | "high";
  status: "todo" | "in_progress" | "done";
  dueDate: string | null;
  createdAt: string;
}

const fieldClassName =
  "rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.72)] text-[#f9faff] placeholder:text-[#8a90a3] focus-visible:ring-0 focus-visible:ring-offset-0";

export default function MyTasks() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [form, setForm] = useState({ title: "", description: "", priority: "normal", dueDate: "" });

  const { data: tasks = [], isLoading, error } = useQuery<MyTask[]>({
    queryKey: ["/api/my/tasks"],
  });

  const createTask = useMutation({
    mutationFn: async () => {
      const payload = {
        ...form,
        dueDate: form.dueDate ? new Date(`${form.dueDate}T00:00:00`).toISOString() : "",
      };
      const res = await apiRequest("POST", "/api/my/tasks", payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/my/tasks"] });
      setForm({ title: "", description: "", priority: "normal", dueDate: "" });
      toast({ title: "Task created" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to create task", description: err.message, variant: "destructive" });
    },
  });

  const updateTask = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<MyTask> }) => {
      const res = await apiRequest("PATCH", `/api/my/tasks/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/my/tasks"] });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to update task", description: err.message, variant: "destructive" });
    },
  });

  const deleteTask = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/my/tasks/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/my/tasks"] });
      toast({ title: "Task deleted" });
    },
  });

  const grouped = {
    todo: tasks.filter((task) => task.status === "todo"),
    in_progress: tasks.filter((task) => task.status === "in_progress"),
    done: tasks.filter((task) => task.status === "done"),
  };

  return (
    <EssPageShell>
    <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
      <Card className={`h-fit rounded-[16px] ${ESS_CARD_CLASS}`}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-[#f9faff]">
            <Plus className="h-5 w-5 text-[#8fc4ff]" />
            New Task
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label className="mb-2 block text-[#c3c8d9]">Title</Label>
            <Input className={`h-[46px] ${fieldClassName}`} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <Label className="mb-2 block text-[#c3c8d9]">Description</Label>
            <Textarea className={`min-h-[110px] ${fieldClassName}`} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-2 block text-[#c3c8d9]">Priority</Label>
              <Select value={form.priority} onValueChange={(priority) => setForm({ ...form, priority })}>
                <SelectTrigger className={`h-[46px] ${fieldClassName}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-[rgba(38,52,83,0.5)] bg-[#0b1020] text-[#f9faff]">
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="normal">Normal</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-2 block text-[#c3c8d9]">Due Date</Label>
              <Input type="date" className={`h-[46px] ${fieldClassName}`} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
            </div>
          </div>
          <Button
            className="w-full bg-[#2f8cff] text-white hover:bg-[#1f78e0]"
            disabled={createTask.isPending || !form.title.trim()}
            onClick={() => createTask.mutate()}
          >
            {createTask.isPending ? "Creating..." : "Create Task"}
          </Button>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {isLoading ? (
          <p className="py-12 text-center text-[#c3c8d9]">Loading tasks...</p>
        ) : error ? (
          <p className="py-12 text-center text-[#ff6b9c]">Unable to load tasks.</p>
        ) : (
          <>
            <TaskSection title="To Do" icon={Circle} tasks={grouped.todo} nextStatus="in_progress" updateTask={updateTask.mutate} deleteTask={deleteTask.mutate} />
            <TaskSection title="In Progress" icon={Clock} tasks={grouped.in_progress} nextStatus="done" updateTask={updateTask.mutate} deleteTask={deleteTask.mutate} />
            <TaskSection title="Done" icon={CheckCircle2} tasks={grouped.done} updateTask={updateTask.mutate} deleteTask={deleteTask.mutate} />
          </>
        )}
      </div>
    </div>
    </EssPageShell>
  );
}

function TaskSection({
  title,
  icon: Icon,
  tasks,
  nextStatus,
  updateTask,
  deleteTask,
}: {
  title: string;
  icon: typeof Circle;
  tasks: MyTask[];
  nextStatus?: MyTask["status"];
  updateTask: (input: { id: string; data: Partial<MyTask> }) => void;
  deleteTask: (id: string) => void;
}) {
  return (
    <Card className={`rounded-[16px] ${ESS_CARD_CLASS}`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[#f9faff]">
          <Icon className="h-5 w-5 text-[#8fc4ff]" />
          {title}
          <span className="text-sm font-normal text-[#8a90a3]">({tasks.length})</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {tasks.length === 0 ? (
          <p className="rounded-[12px] bg-[rgba(38,52,83,0.18)] p-4 text-sm text-[#8a90a3]">No tasks here.</p>
        ) : (
          tasks.map((task) => (
            <div key={task.id} className="rounded-[14px] border border-[rgba(91,112,151,0.22)] bg-[rgba(38,52,83,0.22)] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="font-medium text-[#f9faff]">{task.title}</h3>
                  {task.description && <p className="mt-1 text-sm text-[#c3c8d9]">{task.description}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge className={priorityClass(task.priority)}>{task.priority}</Badge>
                    {task.dueDate && <Badge className="bg-[rgba(47,140,255,0.16)] text-[#8fc4ff]">Due {new Date(task.dueDate).toLocaleDateString()}</Badge>}
                  </div>
                </div>
                <div className="flex gap-2">
                  {nextStatus && (
                    <Button size="sm" variant="ghost" className="text-[#8fc4ff]" onClick={() => updateTask({ id: task.id, data: { status: nextStatus } })}>
                      {nextStatus === "done" ? "Complete" : "Start"}
                    </Button>
                  )}
                  {task.status === "done" && (
                    <Button size="sm" variant="ghost" className="text-[#c3c8d9]" onClick={() => updateTask({ id: task.id, data: { status: "todo" } })}>
                      Reopen
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" className="text-[#ff6b9c]" onClick={() => deleteTask(task.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function priorityClass(priority: string) {
  if (priority === "high") return "border border-[rgba(255,62,122,0.25)] bg-[rgba(255,62,122,0.16)] text-[#ff6b9c]";
  if (priority === "low") return "border border-[rgba(34,197,94,0.25)] bg-[rgba(34,197,94,0.16)] text-green-300";
  return "border border-[rgba(91,112,151,0.25)] bg-[rgba(91,112,151,0.16)] text-[#c3c8d9]";
}
