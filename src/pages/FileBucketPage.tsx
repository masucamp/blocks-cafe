import { RefreshCw, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { fileApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, RequireUser, useAction, useLoad, useUser, Tip } from '../components';
import { useI18n } from '../i18n';

export function FileBucketPage() {
  const { t } = useI18n();
  const user = useUser();
  const photos = useLoad(() => fileApi.listPhotos());
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const { busy, error, run } = useAction();

  const upload = async () => {
    if (!file) return;
    const ok = await run(async () => {
      // 1) the API returns a presigned upload handle, 2) the browser PUTs the file directly
      const handle = await fileApi.createUpload(file.name, file.type, file.size);
      await handle.upload(file);
      return true;
    });
    if (ok) {
      setFile(null);
      if (input.current) input.current.value = '';
      await photos.reload();
    }
  };

  return (
    <BlockPage id="filebucket">
      <Card title="createUploadHandle() → handle.upload(file)">
        <RequireUser>
          <div className="form-row">
            <label className="grow">{t('fb.choose')}
              <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <Tip text={t('tip.fbUpload')} align="end"><button className="primary" disabled={!file || busy} onClick={upload}>
              {busy ? t('fb.uploading') : t('fb.upload')}
            </button></Tip>
          </div>
          <ErrorLine error={error} />
        </RequireUser>
      </Card>

      <Card title={`${t('fb.gallery')} — scan() + getUrl()`} aside={<Tip text={t('tip.refresh')} align="end"><button className="ghost" onClick={() => photos.reload()} aria-label={t('common.refresh')}><RefreshCw size={16} aria-hidden /></button></Tip>}>
        <ErrorLine error={photos.error} />
        {photos.data?.length === 0 && <p className="muted">{t('common.empty')}</p>}
        <div className="gallery">
          {photos.data?.map((p) => (
            <figure key={p.path}>
              <img src={p.url} alt={p.path} loading="lazy" />
              <figcaption>
                <span className="muted small">{(p.size / 1024).toFixed(0)} KB</span>
                {user && (
                  <Tip text={t('tip.fbDelete')} align="end"><button className="ghost"
                    onClick={async () => { await run(() => fileApi.deletePhoto(p.path)); await photos.reload(); }} aria-label={t('fb.delete')}><Trash2 size={16} aria-hidden /></button></Tip>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      </Card>
    </BlockPage>
  );
}
