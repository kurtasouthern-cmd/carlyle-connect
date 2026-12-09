#!/bin/bash
# One-time setup: lets this GitHub repository publish the website to carlyle-connect.web.app
# without any key file (Workload Identity Federation). Safe to run more than once.
# The GitHub repo gets ONLY Firebase Hosting (website publishing) access.
set -u
P=carlyle-connect
N=301255491314
SA=github-deploy@$P.iam.gserviceaccount.com
REPO=kurtasouthern-cmd/carlyle-connect

gcloud config set project $P
echo "1/5 Turning on services"
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com firebasehosting.googleapis.com
echo "2/5 Publish-only account"
gcloud iam service-accounts describe $SA >/dev/null 2>&1 || \
  gcloud iam service-accounts create github-deploy --display-name="GitHub publish - Carlyle Connect website only"
echo "3/5 Website-publishing permission"
for r in roles/firebasehosting.admin roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding $P --member=serviceAccount:$SA --role=$r --condition=None --format=none
done
echo "4/5 Trust GitHub (this repository only)"
gcloud iam workload-identity-pools describe github --location=global >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools create github --location=global --display-name="GitHub"
gcloud iam workload-identity-pools providers describe carlyle-repo --location=global --workload-identity-pool=github >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools providers create-oidc carlyle-repo --location=global --workload-identity-pool=github \
    --display-name="carlyle-connect repo" --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository \
    --attribute-condition="assertion.repository=='$REPO'"
echo "5/5 Link the repository to the publish-only account"
gcloud iam service-accounts add-iam-policy-binding $SA --role=roles/iam.workloadIdentityUser \
  --member=principalSet://iam.googleapis.com/projects/$N/locations/global/workloadIdentityPools/github/attribute.repository/$REPO --format=none
echo "ALL-DONE"
