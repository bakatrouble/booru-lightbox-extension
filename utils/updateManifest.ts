import { type CliOptions, Command, Option, runExit } from 'clipanion';
import { SignJWT } from 'jose';
import ky from 'ky';
import yoctoSpinner from 'yocto-spinner';
import packageJson from '~/package.json';
import 'dotenv/config';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { simpleGit } from 'simple-git';
import { extensionSlug, updateManifestUrl } from '~/wxt.config';

const repoUrl = 'git@github.com:bakatrouble/booru-lightbox-extension.git';

const getAuth = (key: string, secret: string) => {
    const issueTime = Math.floor(Date.now() / 1000);
    return new SignJWT({})
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setIssuer(key)
        .setJti(Math.random().toString())
        .setIssuedAt(issueTime)
        .setExpirationTime(issueTime + 300)
        .sign(new TextEncoder().encode(secret));
};

interface Version {
    id: number;
    file: {
        id: number;
        status: 'unreviewed' | 'public';
        url: string;
    };
    reviewed: boolean;
    version: string;
}

interface ManifestUpdateVersion {
    version: string;
    update_link: string;
}

interface Manifest {
    addons: {
        [key: string]: {
            updates: ManifestUpdateVersion[];
        };
    };
}

class ManifestCommand extends Command {
    amoKey = Option.String('-k,--amo-key', {
        env: 'AMO_KEY',
        required: !import.meta.env.AMO_KEY,
        description: 'AMO key',
    });
    amoSecret = Option.String('-s,--amo-secret', {
        env: 'AMO_SECRET',
        required: !import.meta.env.AMO_SECRET,
        description: 'AMO secret',
    });

    spinner = yoctoSpinner();

    get client() {
        return ky.extend({
            prefix: 'https://addons.mozilla.org/api/v5/addons',
            hooks: {
                beforeRequest: [
                    async ({ request }) => {
                        request.headers.set(
                            'authorization',
                            `JWT ${await getAuth(this.amoKey!, this.amoSecret!)}`,
                        );
                    },
                ],
            },
        });
    }

    async execute() {
        const _name = packageJson.name;
        const version = packageJson.version;

        this.spinner.start(`Waiting for version ${version}...`);

        while (true) {
            const versions = (await this.client
                .get(`addon/${extensionSlug}/versions`, {
                    searchParams: {
                        filter: 'all_with_unlisted',
                    },
                })
                .json()) as { results: Version[] };
            for (const v of versions.results) {
                if (v.version === version) {
                    this.spinner.success(`Version ${version} found!`);
                    this.spinner.start('Downloading xpi...');

                    const xpi = await this.client
                        .get(v.file.url, { prefix: '' })
                        .arrayBuffer();
                    const xpiName = path.basename(v.file.url);

                    const updateManifest = (await ky
                        .get(`${updateManifestUrl}/manifest.json`)
                        .json()) as Manifest;
                    const entry = updateManifest.addons[extensionSlug]!;
                    entry.updates = entry.updates.filter(
                        (v) => v.version !== version,
                    );
                    entry.updates.push({
                        version: version,
                        update_link: `${updateManifestUrl}/${xpiName}`,
                    });

                    this.spinner.success('Downloaded xpi');
                    this.spinner.start('Updating manifest repository...');
                    if (!existsSync('.manifest-repo')) {
                        await simpleGit().clone(repoUrl, '.manifest-repo', {
                            '--branch': 'manifest',
                        });
                    } else {
                        await simpleGit('.manifest-repo').pull();
                    }
                    await fs.writeFile(
                        `.manifest-repo/${xpiName}`,
                        Buffer.from(xpi),
                    );
                    const git = simpleGit('.manifest-repo');
                    try {
                        await fs.writeFile(
                            '.manifest-repo/manifest.json',
                            JSON.stringify(updateManifest, null, 4),
                        );
                        await git.add('manifest.json');
                        await git.add(xpiName);
                        await git.commit(`Update manifest for v${version}`);
                        await git.push();
                        this.spinner.success('Manifest updated successfully!');
                        process.exit();
                    } catch (error) {
                        this.spinner.error(
                            'Error updating manifest repository',
                        );
                        console.error(error);
                        process.exit(1);
                    }
                }
            }
            await new Promise((resolve) => setTimeout(resolve, 5000));
        }
    }
}

const options: Partial<CliOptions> = {
    binaryName: 'pnpm update-manifest',
};

await runExit(options, ManifestCommand);
