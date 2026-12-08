import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './controllers/auth.controller';
import { AuthCleanupJob } from './services/auth-cleanup.job';
import { AuthService } from './services/auth.service';
import { JwtStrategy } from './services/jwt.strategy';
import { SessionsService } from './services/sessions.service';

@Global()
@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: { algorithm: 'HS256' as const, expiresIn: config.get<string>('JWT_ACCESS_EXPIRES_IN', '15m') },
        verifyOptions: { algorithms: ['HS256' as const] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, SessionsService, AuthCleanupJob],
  exports: [AuthService, SessionsService],
})
export class AuthModule {}
