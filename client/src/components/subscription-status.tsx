import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sparkles, Clock, CreditCard, CheckCircle2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";

interface SubscriptionData {
  id: number;
  planType: string;
  status: string;
  startDate: string;
  expiryDate: string;
  monthlyPrice: string;
  isActive: boolean;
  daysRemaining: number;
}

export function SubscriptionStatus() {
  const { toast } = useToast();

  const { data: subscription, isLoading } = useQuery<SubscriptionData>({
    queryKey: ["/api/subscription/status"],
  });

  const upgradeMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/subscription/upgrade"),
    onSuccess: () => {
      toast({
        title: "Upgrade Successful!",
        description: "You now have access to the paid plan for 30 days.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/subscription/status"] });
    },
    onError: (error: any) => {
      toast({
        title: "Upgrade Failed",
        description: error.message || "Failed to upgrade subscription",
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <Card className="hover-elevate" data-testid="card-subscription-status">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Subscription Status
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-sm text-muted-foreground">Loading subscription details...</div>
        </CardContent>
      </Card>
    );
  }

  if (!subscription) {
    return null;
  }

  const isPaid = subscription.planType === "paid";
  const isExpired = subscription.status === "expired" || !subscription.isActive;

  return (
    <Card className="hover-elevate" data-testid="card-subscription-status">
      <CardHeader>
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              Subscription Status
            </CardTitle>
            <CardDescription>
              {isPaid ? "Monthly Plan - $5/month" : "Free Trial"}
            </CardDescription>
          </div>
          <Badge
            variant={isExpired ? "destructive" : "default"}
            data-testid="badge-subscription-status"
          >
            {isExpired ? "Expired" : subscription.status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!isExpired && (
          <div className="flex items-center gap-2 text-sm" data-testid="text-days-remaining">
            <Clock className="h-4 w-4 text-muted-foreground" />
            <span className="text-muted-foreground">
              {subscription.daysRemaining} {subscription.daysRemaining === 1 ? "day" : "days"} remaining
            </span>
          </div>
        )}

        {isPaid && !isExpired && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" />
            <span>Your subscription will renew automatically</span>
          </div>
        )}

        {!isPaid && !isExpired && (
          <div className="rounded-lg bg-muted/50 p-4 space-y-2">
            <div className="text-sm font-medium">Upgrade to unlock full features</div>
            <ul className="text-sm text-muted-foreground space-y-1">
              <li>• Unlimited employee management</li>
              <li>• Advanced attendance tracking</li>
              <li>• Comprehensive payroll reports</li>
              <li>• Priority support</li>
            </ul>
          </div>
        )}

        {isExpired && (
          <div className="rounded-lg bg-destructive/10 dark:bg-destructive/20 p-4 space-y-2">
            <div className="text-sm font-medium text-destructive dark:text-destructive-foreground">
              Your {isPaid ? "subscription" : "trial"} has expired
            </div>
            <p className="text-sm text-muted-foreground">
              Subscribe to continue using StaffSynth and access all features.
            </p>
          </div>
        )}
      </CardContent>
      
      {!isPaid && (
        <CardFooter>
          <Button
            onClick={() => upgradeMutation.mutate()}
            disabled={upgradeMutation.isPending}
            className="w-full"
            data-testid="button-upgrade-subscription"
          >
            <CreditCard className="mr-2 h-4 w-4" />
            {upgradeMutation.isPending
              ? "Processing..."
              : `Upgrade to Paid Plan - $5/month`}
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
