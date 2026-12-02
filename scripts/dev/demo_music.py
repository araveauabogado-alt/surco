import subprocess, os, random, shutil, json
base='/tmp/demo'; shutil.rmtree(base, ignore_errors=True); os.makedirs(base)
M=base+'/Musica'
def mk(d, f, color, title, artist, album, year, track, genre, codec):
    os.makedirs(f'{M}/{d}', exist_ok=True)
    meta=[]
    for k,v in dict(title=title, artist=artist, album=album, date=year, track=track, genre=genre).items():
        if v: meta += ['-metadata', f'{k}={v}']
    img=f'{base}/{color}.jpg'
    if not os.path.exists(img):
        subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','lavfi','-i',f'color=c={color}:s=400x400','-frames:v','1',img],check=True)
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','lavfi','-i',f'sine=frequency={random.randint(300,700)}:duration=20',
      '-i',img,'-map','0:a','-map','1:v','-c:v','copy','-disposition:v','attached_pic',
      *codec.split(), *meta, f'{M}/{d}/{f}'], check=True)
for i,t in enumerate(['Marea baja','Faro apagado','Costa interior','Muelle 7','Niebla'],1):
    mk('descargas/costa', f'0{i} track.flac','0x2E4A63',t,'Los Faros del Sur','Costa interior','2019',str(i),'Indie','-c:a flac -sample_fmt s32 -ar 96000')
for i,t in enumerate(['Primer aviso','Hora azul','Ventanal'],1):
    mk('Vera Molina/Hora azul', f'{i} - {t}.flac','0x5A3B2E',t,'Vera Molina','Hora azul','2021',str(i),'Folk','-c:a flac')
for i,t in enumerate(['Cobre','Sal','Fundición'],1):
    mk('rips/cd2', f'Track0{i}.mp3','0x4A4A1F',t,'Tomás Ibar','Sal y cobre','',str(i),'','-c:a libmp3lame -b:a 320k -id3v2_version 3')
for i,t in enumerate(['Meridiano','Paralelo'],1):
    mk('Ensamble Norte', f'{i} {t}.m4a','0x3B2F52',t,'Ensamble Norte','Cartografía','2023',str(i),'Clásica','-c:a aac -b:a 256k')
os.makedirs(base+'/data', exist_ok=True)
json.dump({"folders":[M],"theme":"dark"}, open(base+'/data/settings.json','w'))
print(sum(len(f) for _,_,f in os.walk(M)))
